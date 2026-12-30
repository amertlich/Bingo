using System.Globalization;
using System.Text;

namespace Bingo.Api.Endpoints;

/// <summary>
/// Decides whether what someone typed is a person's (or a household's) name.
///
/// The name search only answers a full name, so it never lists people the searcher did not already
/// know. Within that, it is forgiving about how the name is typed: letter case, accents,
/// punctuation and the order of first and last name do not matter, and a short form of a first
/// name ("Ben" for "Benjamin") is accepted.
/// </summary>
public static class NameMatcher
{
    /// <summary>The fewest words a search needs: a first name and a last name.</summary>
    public const int MinimumWords = 2;

    /// <summary>The shortest first-name fragment accepted as a short form.</summary>
    private const int ShortFormLength = 3;

    /// <summary>Lower-case words with accents and punctuation removed: "O'Brien-Smith, José" gives obrien, smith, jose.</summary>
    public static string[] Words(string? text)
    {
        var plain = new StringBuilder();
        foreach (var ch in (text ?? "").Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
            if (ch is '\'' or '\u2019') continue;
            plain.Append(char.IsLetterOrDigit(ch) ? char.ToLowerInvariant(ch) : ' ');
        }
        return plain.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries);
    }

    /// <summary>
    /// True when the typed words are this person's name: every word of the last name, plus at least
    /// one word that is their first name or a short form of it, and nothing else.
    /// </summary>
    public static bool IsPerson(IReadOnlyList<string> typed, string firstName, string lastName)
    {
        var first = Words(firstName);
        var remaining = typed.ToList();
        foreach (var word in Words(lastName))
        {
            if (!remaining.Remove(word)) return false;
        }
        return remaining.Count > 0 && remaining.All(word => first.Any(name => IsSameFirstName(word, name)));
    }

    /// <summary>True when the typed words are exactly the household's name, in any order.</summary>
    public static bool IsHousehold(IReadOnlyList<string> typed, string householdName)
    {
        var name = Words(householdName);
        return name.Length == typed.Count && name.Order().SequenceEqual(typed.Order());
    }

    private static bool IsSameFirstName(string typed, string name) =>
        typed == name
        || (typed.Length >= ShortFormLength && name.StartsWith(typed, StringComparison.Ordinal))
        || (name.Length >= ShortFormLength && typed.StartsWith(name, StringComparison.Ordinal));
}
