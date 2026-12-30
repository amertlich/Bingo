using System.Globalization;
using Bingo.Api.Data;

namespace Bingo.Api.Goals;

/// <summary>
/// How the site writes people's names. The ward list gives first names with their middle names
/// ("Marta Ann"), which are kept, because either can be used to sign in, but not shown.
/// </summary>
public static class ShownName
{
    /// <summary>
    /// The first name without middle names. A leading initial keeps the name after it ("J. Reuben").
    /// A name typed on the site is shown as it was typed: "Mary Ann" there is what they go by.
    /// </summary>
    public static string First(string firstName, bool addedInApp)
    {
        if (addedInApp) return firstName;
        var words = firstName.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (words.Length < 2) return firstName;
        var initial = new StringInfo(words[0].TrimEnd('.')).LengthInTextElements <= 1;
        return initial ? $"{words[0]} {words[1]}" : words[0];
    }

    /// <summary>First names for a list of people, by id. Two in one household who would look the same keep theirs in full.</summary>
    public static Dictionary<int, string> FirstNames(IEnumerable<Person> people) => people
        .GroupBy(p => (p.HouseholdId, First(p.FirstName, p.AddedInApp).ToUpperInvariant()))
        .SelectMany(same => same.Select(p => (p.Id, Name: same.Count() > 1 ? p.FirstName : First(p.FirstName, p.AddedInApp))))
        .ToDictionary(p => p.Id, p => p.Name);

    /// <summary>"Marta Ann Jensen" as "Marta J.", which is how a message is signed.</summary>
    public static string Signature(string firstName, string lastName, bool addedInApp)
    {
        var first = First(firstName, addedInApp);
        return lastName.Length == 0 ? first : $"{first} {StringInfo.GetNextTextElement(lastName)}.";
    }
}
