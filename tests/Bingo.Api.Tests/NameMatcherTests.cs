using Bingo.Api.Endpoints;

namespace Bingo.Api.Tests;

public class NameMatcherTests
{
    private static bool IsPerson(string typed, string first, string last) =>
        NameMatcher.IsPerson(NameMatcher.Words(typed), first, last);

    [Theory]
    [InlineData("José O'Brien-Smith", "jose obrien smith")]
    [InlineData("  McKay,   ANN ", "mckay ann")]
    [InlineData("", "")]
    public void Words_ignore_case_accents_and_punctuation(string text, string expected)
    {
        Assert.Equal(expected, string.Join(' ', NameMatcher.Words(text)));
    }

    [Theory]
    [InlineData("Benjamin Carter")]
    [InlineData("carter benjamin")]
    [InlineData("Carter, Benjamin")]
    [InlineData("Ben Carter")]
    public void A_person_is_found_by_either_order_and_by_a_short_first_name(string typed)
    {
        Assert.True(IsPerson(typed, "Benjamin", "Carter"));
    }

    [Theory]
    [InlineData("Carter")]
    [InlineData("Benjamin")]
    [InlineData("B Carter")]
    [InlineData("Be Carter")]
    [InlineData("Benjamin Cart")]
    [InlineData("Benjamin Carter Jones")]
    [InlineData("Anna Carter")]
    public void A_partial_or_different_name_is_not_a_match(string typed)
    {
        Assert.False(IsPerson(typed, "Benjamin", "Carter"));
    }

    [Fact]
    public void A_longer_form_of_a_short_stored_name_matches()
    {
        Assert.True(IsPerson("Alexander Reyes", "Alex", "Reyes"));
    }

    [Theory]
    [InlineData("Mary Ann Van Dyke")]
    [InlineData("Mary Van Dyke")]
    [InlineData("van dyke ann")]
    public void Names_of_several_words_match_with_the_whole_last_name(string typed)
    {
        Assert.True(IsPerson(typed, "Mary Ann", "Van Dyke"));
        Assert.False(IsPerson("Mary Dyke", "Mary Ann", "Van Dyke"));
    }

    [Fact]
    public void A_household_needs_its_exact_name_in_any_order()
    {
        Assert.True(NameMatcher.IsHousehold(NameMatcher.Words("household jensen"), "Jensen household"));
        Assert.False(NameMatcher.IsHousehold(NameMatcher.Words("jensen"), "Jensen household"));
        Assert.False(NameMatcher.IsHousehold(NameMatcher.Words("jensen household two"), "Jensen household"));
    }
}
