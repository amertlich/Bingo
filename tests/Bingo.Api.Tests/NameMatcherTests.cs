using Bingo.Api.Endpoints;

namespace Bingo.Api.Tests;

public class NameMatcherTests
{
    private static bool IsPerson(string typed, string first, string last) =>
        NameMatcher.IsPerson(NameMatcher.Words(typed), first, last);

    [Theory]
    [InlineData("José O'Brien-Smith", "jose obrien smith")]
    [InlineData("  McKay,   ANN ", "mckay ann")]
    [InlineData("Jørgensen Strauß Łukasz", "jorgensen strauss lukasz")]
    [InlineData("Tu\u02BBipulotu Ka\u2018ili O\u2019Brien", "tuipulotu kaili obrien")]
    [InlineData("", "")]
    public void Words_are_as_they_would_be_typed_on_a_plain_keyboard(string text, string expected)
    {
        Assert.Equal(expected, string.Join(' ', NameMatcher.Words(text)));
    }

    [Theory]
    [InlineData("Benjamin Carter")]
    [InlineData("carter benjamin")]
    [InlineData("Carter, Benjamin")]
    [InlineData("Benj Carter")]
    [InlineData("Benjamin Lee Carter")]
    [InlineData("Carter, Benjamin L.")]
    public void A_person_is_found_by_either_order_a_short_first_name_or_with_a_middle_name(string typed)
    {
        Assert.True(IsPerson(typed, "Benjamin", "Carter"));
    }

    [Theory]
    [InlineData("Carter")]
    [InlineData("Benjamin")]
    [InlineData("B Carter")]
    [InlineData("Ben Carter")]
    [InlineData("Benjamin Cart")]
    [InlineData("Anna Carter")]
    [InlineData("Anna Benjamin Carter")]
    [InlineData("Benjamin A B C Carter")]
    public void A_partial_or_different_name_is_not_a_match(string typed)
    {
        Assert.False(IsPerson(typed, "Benjamin", "Carter"));
    }

    [Fact]
    public void Several_first_names_cannot_be_tried_in_one_search()
    {
        // Only the word typed as the first name is compared, so this finds Aaron and not Abby.
        Assert.True(IsPerson("Aaron Abby Carter", "Aaron", "Carter"));
        Assert.False(IsPerson("Aaron Abby Carter", "Abby", "Carter"));
    }

    [Fact]
    public void A_longer_form_of_a_short_stored_name_matches()
    {
        Assert.True(IsPerson("Alexander Reyes", "Alex", "Reyes"));
    }

    [Theory]
    [InlineData("John Smith")]
    [InlineData("John Smith Jr")]
    [InlineData("Smith Jr., John")]
    public void A_suffix_may_be_typed_or_left_out(string typed)
    {
        Assert.True(IsPerson(typed, "John", "Smith Jr."));
        Assert.True(IsPerson(typed, "John", "Smith"));
    }

    [Theory]
    [InlineData("Mary Smith-Jones")]
    [InlineData("Mary Smith Jones")]
    [InlineData("Mary Smith")]
    [InlineData("jones, mary")]
    public void Either_half_of_a_hyphenated_last_name_will_do(string typed)
    {
        Assert.True(IsPerson(typed, "Mary", "Smith-Jones"));
    }

    [Theory]
    [InlineData("Mary Ann Van Dyke")]
    [InlineData("Mary Van Dyke")]
    [InlineData("van dyke ann")]
    public void A_last_name_of_several_words_has_to_be_typed_whole(string typed)
    {
        Assert.True(IsPerson(typed, "Mary Ann", "Van Dyke"));
        Assert.False(IsPerson("Mary Dyke", "Mary Ann", "Van Dyke"));
    }

    [Theory]
    [InlineData("Lars Jorgensen", "Lars", "Jørgensen")]
    [InlineData("Sione Tuipulotu", "Sione", "Tu\u02BBipulotu")]
    [InlineData("Sione Tu\u02BBipulotu", "Sione", "Tuipulotu")]
    [InlineData("Mele Ka'ili", "Mele", "Ka\u2018ili")]
    [InlineData("Jose Pena", "José", "Peña")]
    public void Special_letters_and_marks_do_not_have_to_be_typed(string typed, string first, string last)
    {
        Assert.True(IsPerson(typed, first, last));
    }

    [Fact]
    public void A_household_needs_its_exact_name_in_any_order()
    {
        Assert.True(NameMatcher.IsHousehold(NameMatcher.Words("household jensen"), "Jensen household"));
        Assert.False(NameMatcher.IsHousehold(NameMatcher.Words("jensen"), "Jensen household"));
        Assert.False(NameMatcher.IsHousehold(NameMatcher.Words("jensen household two"), "Jensen household"));
    }
}
