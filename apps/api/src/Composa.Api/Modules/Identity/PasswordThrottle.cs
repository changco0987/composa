using System.Collections.Concurrent;
using System.Net;

namespace Composa.Api.Modules.Identity;

/// <summary>
/// Wrong passwords, counted per account and client network (an IPv4 address, or an IPv6 /64). Five in a row lock that
/// pair out for 5 minutes, doubling for each lockout in a row (capped near a day), so guessing stays slow while a stranger
/// elsewhere can't lock the owner out. Wrong two-factor codes still lock the whole account (the password was right).
/// Guessing spread over many networks is capped too: past <see cref="AccountCeiling"/> failures in an hour, the account's
/// password sign-in pauses for 15 minutes (Google and passkeys still work).
/// </summary>
/// <remarks>shortcut: kept in memory, so a restart forgets it and only one API instance is supported; move to the database or Redis if the API scales out.</remarks>
internal static class PasswordThrottle
{
    private const int MaxFailures = 5, PruneAbove = 10_000, AccountCeiling = 50;
    private static readonly TimeSpan LockoutTime = TimeSpan.FromMinutes(5), AccountWindow = TimeSpan.FromHours(1), AccountPause = TimeSpan.FromMinutes(15);

    private sealed class Entry { public int Failures, Lockouts; public DateTime LockedUntil, Touched; }
    private static readonly ConcurrentDictionary<string, Entry> Entries = new();
    private static long lastPruneTicks;

    internal static string Network(IPAddress? ip)
    {
        if (ip is null) return "unknown";
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (ip.AddressFamily != System.Net.Sockets.AddressFamily.InterNetworkV6) return ip.ToString();
        return Convert.ToHexString(ip.GetAddressBytes(), 0, 8) + "/64"; // one household or device usually gets a whole /64
    }

    private static string Key(Guid userId, HttpContext ctx) => $"{userId}|{Network(ctx.Connection.RemoteIpAddress)}";

    private static string AccountKey(Guid userId) => $"{userId}|*";

    public static bool IsLocked(Guid userId, HttpContext ctx)
    {
        var now = DateTime.UtcNow;
        foreach (var key in new[] { Key(userId, ctx), AccountKey(userId) })
            if (Entries.TryGetValue(key, out var e))
                lock (e) if (e.LockedUntil > now) return true;
        return false;
    }

    public static void Fail(Guid userId, HttpContext ctx)
    {
        var now = DateTime.UtcNow;
        var e = Entries.GetOrAdd(Key(userId, ctx), _ => new Entry());
        lock (e)
        {
            e.Touched = now;
            if (++e.Failures >= MaxFailures)
            {
                e.LockedUntil = now + LockoutTime * Math.Pow(2, Math.Min(e.Lockouts, 8));
                e.Failures = 0;
                e.Lockouts++;
            }
        }
        var all = Entries.GetOrAdd(AccountKey(userId), _ => new Entry());
        lock (all)
        {
            if (now - all.Touched > AccountWindow) all.Failures = 0; // a fresh hour
            if (all.Failures == 0) all.Touched = now;                // start of the window
            if (++all.Failures > AccountCeiling) { all.LockedUntil = now + AccountPause; all.Failures = 0; }
        }
        if (Entries.Count > PruneAbove) Prune(now);
    }

    public static void Clear(Guid userId, HttpContext ctx) => Entries.TryRemove(Key(userId, ctx), out _);

    /// <summary>Forgets every lockout of this account, from every network (an admin's reset).</summary>
    public static void ClearUser(Guid userId)
    {
        var prefix = $"{userId}|";
        foreach (var k in Entries.Keys.Where(k => k.StartsWith(prefix, StringComparison.Ordinal))) Entries.TryRemove(k, out _);
    }

    private static void Prune(DateTime now)
    {
        var last = Interlocked.Read(ref lastPruneTicks);
        if (now.Ticks - last < TimeSpan.TicksPerMinute || Interlocked.CompareExchange(ref lastPruneTicks, now.Ticks, last) != last) return; // one sweep a minute at most
        foreach (var (k, e) in Entries)
            lock (e)
                if (e.LockedUntil < now && e.Touched < now - AccountWindow) Entries.TryRemove(k, out _);
    }
}
