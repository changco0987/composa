using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Composa.Api.Modules.DesignSystems.Contracts;

namespace Composa.Api.Shared;

/// <summary>Last-resort mapping so a lost race on a version or unique index is a 409 instead of a 500.</summary>
public sealed class ApiExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        var (status, title, detail) = ex switch
        {
            DbUpdateConcurrencyException => (409, "Edit conflict", "Someone else changed this since you loaded it."),
            DbUpdateException u when Problems.IsUniqueViolation(u) => (409, "Already exists", "A record with the same name already exists."),
            SnapshotValidationException s => (400, "Bad request", s.Message),
            BadHttpRequestException b => (b.StatusCode, b.StatusCode == 413 ? "Request too large" : "Bad request", b.Message),
            _ => (0, "", ""),
        };
        if (status == 0) return false;
        ctx.Response.StatusCode = status;
        return await problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = ctx, Exception = ex,
            ProblemDetails = new ProblemDetails { Status = status, Title = title, Detail = detail },
        });
    }
}
