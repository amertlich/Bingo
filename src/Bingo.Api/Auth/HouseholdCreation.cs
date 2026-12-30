using System.Security.Cryptography;
using System.Text;

namespace Bingo.Api.Auth;

public enum CreationCodeCheck { Ok, Wrong, Paused }

/// <summary>
/// Lets someone who is not on the ward list set up a household for themselves, if they know the
/// creation code. The code is six digits, set as Bingo:HouseholdCreationCode; with no code set the
/// feature is off. Wrong codes are counted across everyone, and too many pause the feature for a while.
/// </summary>
public sealed class HouseholdCreation
{
    public const int CodeLength = 6;
    public const int WrongCodesBeforePause = 10;
    public static readonly TimeSpan PauseDuration = TimeSpan.FromMinutes(15);

    private readonly byte[]? _code;
    private readonly TimeProvider _clock;
    private readonly Lock _gate = new();
    private int _wrongCodes;
    private DateTimeOffset? _pausedUntil;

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

    public CreationCodeCheck Check(string? typed)
    {
        lock (_gate)
        {
            var now = _clock.GetUtcNow();
            if (_pausedUntil > now) return CreationCodeCheck.Paused;

            if (_code is not null && IsCode(typed) && CryptographicOperations.FixedTimeEquals(_code, Encoding.ASCII.GetBytes(typed!)))
            {
                _wrongCodes = 0;
                _pausedUntil = null;
                return CreationCodeCheck.Ok;
            }

            if (++_wrongCodes >= WrongCodesBeforePause)
            {
                _wrongCodes = 0;
                _pausedUntil = now + PauseDuration;
            }
            return CreationCodeCheck.Wrong;
        }
    }

    private static bool IsCode(string? text) => text is { Length: CodeLength } && text.All(char.IsAsciiDigit);
}
