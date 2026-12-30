using System.Security.Cryptography;
using System.Text;

namespace Bingo.Api.Auth;

public enum CreationCodeCheck { Ok, Wrong, Paused }

/// <summary>
/// Lets someone who is not on the ward list set up a household for themselves, if they know the
/// creation code. The code is six digits, set as Bingo:HouseholdCreationCode; with no code set the
/// feature is off. The same code also takes down messages.
///
/// Wrong codes are counted for each address, and too many pause that address for a while, so one
/// visitor's mistakes do not shut everyone else out. A much larger count across all addresses
/// pauses the feature for everyone.
/// </summary>
public sealed class HouseholdCreation
{
    public const int CodeLength = 6;
    public const int WrongCodesPerAddress = 5;
    public const int WrongCodesOverall = 100;
    public static readonly TimeSpan PauseDuration = TimeSpan.FromMinutes(15);
    /// <summary>Wrong codes older than this are forgotten.</summary>
    public static readonly TimeSpan CountingWindow = TimeSpan.FromHours(1);

    private const string Everyone = "";
    private const int AddressesRemembered = 5000;

    private sealed class Tally
    {
        public int WrongCodes;
        public DateTimeOffset LastWrong;
        public DateTimeOffset? PausedUntil;
    }

    private readonly byte[]? _code;
    private readonly TimeProvider _clock;
    private readonly Lock _gate = new();
    private readonly Dictionary<string, Tally> _tallies = new(StringComparer.Ordinal);

    public HouseholdCreation(IConfiguration configuration, TimeProvider clock)
    {
        _clock = clock;
        var configured = configuration["Bingo:HouseholdCreationCode"]?.Trim();
        IsMisconfigured = !string.IsNullOrEmpty(configured) && !IsCode(configured);
        _code = IsCode(configured) ? Encoding.ASCII.GetBytes(configured!) : null;
    }

    public bool Enabled => _code is not null;

    /// <summary>A code was set but is not six digits, so the feature stays off. Startup logs this.</summary>
    public bool IsMisconfigured { get; }

    /// <summary>Checks a code typed by the visitor at this address.</summary>
    public CreationCodeCheck Check(string? typed, string address)
    {
        // "" stands for everyone, so a real address is never allowed to be empty.
        if (address.Length == 0) address = "unknown";

        lock (_gate)
        {
            var now = _clock.GetUtcNow();
            if (IsPaused(Everyone, now) || IsPaused(address, now)) return CreationCodeCheck.Paused;

            if (_code is not null && IsCode(typed) && CryptographicOperations.FixedTimeEquals(_code, Encoding.ASCII.GetBytes(typed!)))
            {
                _tallies.Remove(address);
                return CreationCodeCheck.Ok;
            }

            CountWrong(address, WrongCodesPerAddress, now);
            CountWrong(Everyone, WrongCodesOverall, now);
            return CreationCodeCheck.Wrong;
        }
    }

    private bool IsPaused(string key, DateTimeOffset now) =>
        _tallies.TryGetValue(key, out var tally) && tally.PausedUntil > now;

    private void CountWrong(string key, int limit, DateTimeOffset now)
    {
        if (!_tallies.TryGetValue(key, out var tally))
        {
            if (_tallies.Count >= AddressesRemembered) ForgetOld(now);
            _tallies[key] = tally = new Tally();
        }

        // Mistakes do not add up for ever: after a quiet spell the count starts again.
        if (now - tally.LastWrong > CountingWindow) tally.WrongCodes = 0;
        tally.LastWrong = now;

        if (++tally.WrongCodes >= limit)
        {
            tally.WrongCodes = 0;
            tally.PausedUntil = now + PauseDuration;
        }
    }

    private void ForgetOld(DateTimeOffset now)
    {
        foreach (var key in _tallies.Where(t => t.Key != Everyone && now - t.Value.LastWrong > CountingWindow).Select(t => t.Key).ToList())
            _tallies.Remove(key);
        // Still full of recent addresses: start over rather than grow without limit.
        if (_tallies.Count >= AddressesRemembered)
        {
            _tallies.TryGetValue(Everyone, out var everyone);
            _tallies.Clear();
            if (everyone is not null) _tallies[Everyone] = everyone;
        }
    }

    private static bool IsCode(string? text) => text is { Length: CodeLength } && text.All(char.IsAsciiDigit);
}
