using System.Text.RegularExpressions;
using Bingo.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Bingo.Api.Auth;

public enum PinCheck { Ok, Wrong, Locked }

/// <summary>
/// Hashes and checks PINs. Failed attempts and the lock they lead to are stored on the row,
/// so a restart does not clear them.
/// </summary>
public sealed partial class PinService(TimeProvider clock)
{
    public const int MaxAttempts = 5;
    public static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);

    // The round count is set here so that importing a whole ward stays quick on a small server.
    // Hashes made with a different count still verify.
    private static readonly PasswordHasher<object> Hasher =
        new(Options.Create(new PasswordHasherOptions { IterationCount = 10_000 }));
    private static readonly object HashUser = new();

    [GeneratedRegex(@"^\d{4}$")]
    private static partial Regex PinPattern();

    public static bool IsValidPin(string? pin) => pin is not null && PinPattern().IsMatch(pin);

    public static string Hash(string pin) => Hasher.HashPassword(HashUser, pin);

    public Task<PinCheck> CheckPersonAsync(BingoDb db, int personId, string pin, CancellationToken ct = default) =>
        CheckAsync(db.People, personId, pin, ct);

    public Task<PinCheck> CheckHouseholdAsync(BingoDb db, int householdId, string pin, CancellationToken ct = default) =>
        CheckAsync(db.Households, householdId, pin, ct);

    /// <summary>
    /// Checks a PIN against one row. The attempt is counted before the PIN is looked at, in a single
    /// UPDATE that only succeeds while the row is not locked, so attempts that arrive together are
    /// each counted.
    /// </summary>
    private async Task<PinCheck> CheckAsync<T>(DbSet<T> rows, int id, string pin, CancellationToken ct)
        where T : class, IPinHolder
    {
        var pinHash = await rows.Where(r => r.Id == id).Select(r => r.PinHash).FirstOrDefaultAsync(ct);
        if (pinHash is null) return PinCheck.Wrong;

        var now = clock.GetUtcNow().UtcDateTime;
        DateTime? lockUntil = now + LockoutDuration;

        // A lock still on the row here has expired, so the count starts again at one.
        var counted = await rows
            .Where(r => r.Id == id && (r.LockedUntilUtc == null || r.LockedUntilUtc <= now))
            .ExecuteUpdateAsync(set => set
                .SetProperty(r => r.FailedPinAttempts, r => r.LockedUntilUtc != null ? 1 : r.FailedPinAttempts + 1)
                .SetProperty(r => r.LockedUntilUtc, r => (r.LockedUntilUtc != null ? 1 : r.FailedPinAttempts + 1) >= MaxAttempts ? lockUntil : null), ct);
        if (counted == 0) return PinCheck.Locked;

        if (Hasher.VerifyHashedPassword(HashUser, pinHash, pin) == PasswordVerificationResult.Failed)
            return PinCheck.Wrong;

        await rows.Where(r => r.Id == id).ExecuteUpdateAsync(set => set
            .SetProperty(r => r.FailedPinAttempts, 0)
            .SetProperty(r => r.LockedUntilUtc, (DateTime?)null), ct);
        return PinCheck.Ok;
    }
}
