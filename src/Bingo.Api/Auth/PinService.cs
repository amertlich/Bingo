using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;

namespace Bingo.Api.Auth;

public enum PinCheck { Ok, Wrong, Locked }

/// <summary>
/// PINs are four digits, so the hash alone cannot protect them: there are only 10,000 to try.
/// The lockout is what keeps cards private, and it is stored on the row so a restart does not clear it.
/// </summary>
public sealed partial class PinService(TimeProvider clock)
{
    public const int MaxAttempts = 5;
    public static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);

    private static readonly PasswordHasher<object> Hasher = new();
    private static readonly object HashUser = new();

    [GeneratedRegex(@"^\d{4}$")]
    private static partial Regex PinPattern();

    public static bool IsValidPin(string? pin) => pin is not null && PinPattern().IsMatch(pin);

    public static string Hash(string pin) => Hasher.HashPassword(HashUser, pin);

    /// <summary>Checks a PIN and updates the attempt counters. The caller saves the change.</summary>
    public PinCheck Check(string pin, string pinHash, ref int failedAttempts, ref DateTime? lockedUntilUtc)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        if (lockedUntilUtc is { } until && until > now)
            return PinCheck.Locked;

        if (Hasher.VerifyHashedPassword(HashUser, pinHash, pin) != PasswordVerificationResult.Failed)
        {
            failedAttempts = 0;
            lockedUntilUtc = null;
            return PinCheck.Ok;
        }

        failedAttempts++;
        if (failedAttempts >= MaxAttempts)
        {
            failedAttempts = 0;
            lockedUntilUtc = now + LockoutDuration;
        }
        return PinCheck.Wrong;
    }
}
