using System.Globalization;
using System.Text;

namespace Bingo.Api.Endpoints;

/// <summary>
/// Decides whether what someone typed is a person's (or a household's) name.
///
/// The name search answers a first and last name, not a fragment. Within that it is forgiving
/// about how the name is typed: letter case, accents, punctuation and the order of the two names
/// do not matter; a middle name, or a suffix such as "Jr", may be typed or left out; either half
/// of a hyphenated last name will do; and a short form of a first name ("Alex" for "Alexander")
/// is accepted.
/// </summary>
public static class NameMatcher
{
    /// <summary>The fewest words a search needs: a first name and a last name.</summary>
    public const int MinimumWords = 2;

    /// <summary>The shortest first-name fragment accepted as a short form.</summary>
    private const int ShortFormLength = 4;

    /// <summary>How many words may follow the first name: middle names or initials, which are not checked.</summary>
    private const int MaxMiddleWords = 2;

    private static readonly HashSet<string> Suffixes = ["jr", "sr", "ii", "iii", "iv"];

    /// <summary>Lower-case words with accents and punctuation removed: "O'Brien-Smith, José" gives obrien, smith, jose.</summary>
    public static string[] Words(string? text)
    {
        var plain = new StringBuilder();
        foreach (var ch in (text ?? "").Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
            // Every mark used as an apostrophe is dropped, so that O'Brien, O’Brien and Tuʻipulotu
            // are one word however they were typed.
            if (ch is '\'' or '`' or '\u00B4' or '\u2018' or '\u2019' or '\u02B9' or '\u02BB' or '\u02BC' or '\u02BD' or '\uA78C') continue;
            plain.Append(Fold(char.ToLowerInvariant(ch)));
        }
        return plain.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries);
    }

    /// <summary>
    /// True when the typed words are this person's name: their last name, and before any middle
    /// names a word that is their first name or a short form of it.
    /// </summary>
    public static bool IsPerson(IReadOnlyList<string> typed, string firstName, string lastName)
    {
        var first = Words(firstName);
        var given = WithoutSuffixes(typed);

        foreach (var last in LastNameForms(lastName))
        {
            var remaining = given.ToList();
            if (last.Any(word => !remaining.Remove(word))) continue;

            // What is left is the first name and perhaps middle names, in the order typed. Only the
            // first of them is compared, so a list of first names cannot be tried in one search.
            if (remaining.Count is > 0 and <= 1 + MaxMiddleWords && first.Any(name => IsSameFirstName(remaining[0], name)))
                return true;
        }
        return false;
    }

    /// <summary>True when the typed words are exactly the household's name, in any order.</summary>
    public static bool IsHousehold(IReadOnlyList<string> typed, string householdName)
    {
        var name = Words(householdName);
        return name.Length == typed.Count && name.Order().SequenceEqual(typed.Order());
    }

    /// <summary>
    /// The forms of a last name that count as typing it: the whole name, and for a hyphenated name
    /// either half, since people often go by one of them. A name of several words with no hyphen
    /// ("Van Dyke") has to be typed whole.
    /// </summary>
    private static IEnumerable<string[]> LastNameForms(string lastName)
    {
        var whole = WithoutSuffixes(Words(lastName));
        yield return whole;

        var halves = lastName.Split(['-', '\u2010', '\u2011', '\u2013'], StringSplitOptions.RemoveEmptyEntries);
        if (halves.Length < 2) yield break;
        foreach (var half in halves)
        {
            var words = WithoutSuffixes(Words(half));
            if (words.Length > 0) yield return words;
        }
    }

    /// <summary>Drops "Jr", "III" and the like, unless that would leave nothing.</summary>
    private static string[] WithoutSuffixes(IReadOnlyList<string> words)
    {
        var kept = words.Where(word => !Suffixes.Contains(word)).ToArray();
        return kept.Length > 0 ? kept : words.ToArray();
    }

    private static bool IsSameFirstName(string typed, string name) =>
        typed == name
        || (typed.Length >= ShortFormLength && name.StartsWith(typed, StringComparison.Ordinal))
        || (name.Length >= ShortFormLength && typed.StartsWith(name, StringComparison.Ordinal));

    /// <summary>
    /// A letter or digit as it would be typed on a plain keyboard, or a space for anything else.
    /// These are the letters that Unicode does not split into a base letter and an accent.
    /// </summary>
    private static string Fold(char ch) => ch switch
    {
        'ø' => "o",
        'ß' => "ss",
        'æ' => "ae",
        'œ' => "oe",
        'ł' => "l",
        'đ' or 'ð' => "d",
        'þ' => "th",
        'ı' => "i",
        _ => char.IsLetterOrDigit(ch) ? ch.ToString() : " ",
    };
}
