using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MySqlConnector;

namespace Composa.Api.Shared;

public static class Problems
{
    public static ProblemHttpResult BadRequest(string detail, IEnumerable<string>? errors = null) =>
        TypedResults.Problem(new ProblemDetails
        {
            Status = 400, Title = "Bad request", Detail = detail,
            Extensions = { ["errors"] = errors?.ToArray() ?? [detail] },
        });

    public static ProblemHttpResult Invalid(IReadOnlyCollection<string> errors) =>
        BadRequest(string.Join("; ", errors.Take(5)), errors);

    public static ProblemHttpResult NotFound(string detail = "Not found") =>
        TypedResults.Problem(detail, statusCode: 404, title: "Not found");

    public static ProblemHttpResult Forbidden(string detail = "You do not have permission to do this") =>
        TypedResults.Problem(detail, statusCode: 403, title: "Forbidden");

    public static ProblemHttpResult Unauthorized(string detail = "Invalid credentials") => TypedResults.Problem(detail, statusCode: 401, title: "Unauthorized");

    public static ProblemHttpResult EditConflict() =>
        TypedResults.Problem("Someone else changed this since you loaded it.", statusCode: 409, title: "Edit conflict");

    public static ProblemHttpResult Conflict(string title, string detail) => TypedResults.Problem(detail, statusCode: 409, title: title);

    public static bool IsUniqueViolation(DbUpdateException ex) =>
        ex.InnerException is MySqlException { ErrorCode: MySqlErrorCode.DuplicateKeyEntry };
}
