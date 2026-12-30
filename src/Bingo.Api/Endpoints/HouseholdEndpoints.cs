using Bingo.Api.Auth;
using Bingo.Api.Data;
using Bingo.Api.Goals;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Endpoints;

/// <summary>Item is for checklists, Done for checks and checklist items, Delta for counters.</summary>
public sealed record ProgressRequest(string? Item, bool? Done, int? Delta);
public sealed record MessageRequest(string? Text, bool ShowName, string? Key = null);
public sealed record AddMemberRequest(string? FirstName, string? LastName, string? Pin);

public static class HouseholdEndpoints
{
    public const int MaxMembers = 20;
    public const int MaxCount = 100_000;
    public const int MaxMessages = 200;

    public static void MapHouseholdEndpoints(this IEndpointRouteBuilder api)
    {
        var group = api.MapGroup("").RequireAuthorization();

        group.MapGet("/household", async (HttpContext http, CardService cards, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            var view = await cards.GetHouseholdAsync(user.HouseholdId, ct);
            return view is null ? Results.Unauthorized() : Results.Ok(view);
        });

        // Anyone signed in to a household, with their own PIN or the household's, can mark progress
        // for any of its members. This is the one place to tighten if that should change.
        group.MapPut("/people/{personId:int}/progress/{goalId}", async (
            int personId, string goalId, ProgressRequest request,
            HttpContext http, BingoDb db, GoalCatalog catalog, CardService cards, TimeProvider clock, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            var inHousehold = await db.People.AnyAsync(p => p.Id == personId && p.HouseholdId == user.HouseholdId, ct);
            if (!inHousehold) return Results.NotFound();

            var goal = catalog.Find(goalId);
            if (goal is null) return Results.NotFound();
            if (goal.ForHousehold) return Bad("This space is tracked for the whole household, not for one person.");

            var refusal = await WriteAsync(db, catalog, clock, goal, request, "Progress", "PersonId", personId, ct);
            return refusal ?? Results.Ok(await cards.GetHouseholdAsync(user.HouseholdId, ct));
        });

        // Adds one to a counter together with a few words about it. The two are saved as one, so
        // there is never a message without its act. A message sent again with the same key, because the
        // answer to the first never arrived, is not added twice.
        group.MapPost("/people/{personId:int}/messages/{goalId}", async (
            int personId, string goalId, MessageRequest request,
            HttpContext http, BingoDb db, GoalCatalog catalog, CardService cards, TimeProvider clock, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            var inHousehold = await db.People.AnyAsync(p => p.Id == personId && p.HouseholdId == user.HouseholdId, ct);
            if (!inHousehold || catalog.Find(goalId) is not { Messages: true } goal) return Results.NotFound();

            var text = Tidy(request.Text);
            if (text.Length == 0) return Bad("Write a few words about what was done.");
            if (text.Length > GoalMessage.MaxLength) return Bad($"A message can be up to {GoalMessage.MaxLength} characters.");
            if (request.Key is { Length: 0 or > GoalMessage.MaxKeyLength }) return Bad("That message could not be read. Refresh the page and try again.");

            // Only one of these runs at a time, so two copies sent together cannot both get past the check.
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            if (request.Key is not null && await db.Messages.AnyAsync(m => m.PersonId == personId && m.SendKey == request.Key, ct))
                return Results.Ok(await cards.GetHouseholdAsync(user.HouseholdId, ct));
            if (await db.Messages.CountAsync(m => m.PersonId == personId && m.GoalId == goalId, ct) >= MaxMessages)
                return Bad($"One person can write up to {MaxMessages} messages. You can still add acts without one.");

            var refusal = await WriteAsync(db, catalog, clock, goal, new ProgressRequest(null, null, 1), "Progress", "PersonId", personId, ct);
            if (refusal is not null) return refusal;
            db.Messages.Add(new GoalMessage
            {
                PersonId = personId, GoalId = goalId, Text = text, ShowName = request.ShowName, CreatedUtc = clock.GetUtcNow().UtcDateTime,
                SendKey = request.Key,
            });
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return Results.Ok(await cards.GetHouseholdAsync(user.HouseholdId, ct));
        });

        // Takes back the words and leaves the act counted. This works even after a space has closed:
        // people can always withdraw something they wrote.
        group.MapDelete("/people/{personId:int}/messages/{messageId:int}", async (
            int personId, int messageId, HttpContext http, BingoDb db, CardService cards, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            var removed = await db.Messages
                .Where(m => m.Id == messageId && m.PersonId == personId && m.Person.HouseholdId == user.HouseholdId)
                .ExecuteDeleteAsync(ct);
            return removed == 0 ? Results.NotFound() : Results.Ok(await cards.GetHouseholdAsync(user.HouseholdId, ct));
        });

        // Goals a household does together, such as family home evening: one tally for everyone.
        group.MapPut("/household/progress/{goalId}", async (
            string goalId, ProgressRequest request,
            HttpContext http, BingoDb db, GoalCatalog catalog, CardService cards, TimeProvider clock, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            var goal = catalog.Find(goalId);
            if (goal is null) return Results.NotFound();
            if (!goal.ForHousehold) return Bad("This space is tracked for each person.");

            var refusal = await WriteAsync(db, catalog, clock, goal, request, "HouseholdProgress", "HouseholdId", user.HouseholdId, ct);
            return refusal ?? Results.Ok(await cards.GetHouseholdAsync(user.HouseholdId, ct));
        });

        // For anyone the ward list missed. They get their own card and PIN.
        group.MapPost("/household/members", async (
            AddMemberRequest request, HttpContext http, BingoDb db, CardService cards, TimeProvider clock, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            var firstName = (request.FirstName ?? "").Trim();
            if (firstName.Length is 0 or > 50) return Bad("Enter a first name.");
            if (!PinService.IsValidPin(request.Pin)) return Bad("A PIN is four digits.");

            var household = await db.Households.Include(h => h.People).FirstOrDefaultAsync(h => h.Id == user.HouseholdId, ct);
            if (household is null) return Results.Unauthorized();
            if (household.People.Count >= MaxMembers) return Bad($"A household can have up to {MaxMembers} people.");

            var lastName = (request.LastName ?? "").Trim();
            if (lastName.Length == 0) lastName = household.People.OrderBy(p => p.Id).FirstOrDefault()?.LastName ?? "";
            if (lastName.Length > 50) return Bad("That last name is too long.");

            if (household.People.Any(p => string.Equals(p.FirstName, firstName, StringComparison.OrdinalIgnoreCase)
                                       && string.Equals(p.LastName, lastName, StringComparison.OrdinalIgnoreCase)))
                return Bad($"{firstName} is already in this household.");

            household.People.Add(new Person
            {
                FirstName = firstName,
                LastName = lastName,
                PinHash = PinService.Hash(request.Pin!),
                AddedInApp = true,
                CreatedUtc = clock.GetUtcNow().UtcDateTime,
            });
            await db.SaveChangesAsync(ct);
            return Results.Ok(await cards.GetHouseholdAsync(user.HouseholdId, ct));
        });
    }

    /// <summary>
    /// Applies one change to a person's or a household's progress. Returns the refusal, or null when
    /// the change was made. <paramref name="table"/> and <paramref name="ownerColumn"/> are fixed
    /// names chosen by the callers above, never anything from the request.
    /// </summary>
    private static async Task<IResult?> WriteAsync(
        BingoDb db, GoalCatalog catalog, TimeProvider clock, GoalDefinition goal, ProgressRequest request,
        string table, string ownerColumn, int ownerId, CancellationToken ct)
    {
        var today = catalog.Today(clock);
        if (!catalog.CanChange(goal, today))
        {
            return Bad(GoalCatalog.StatusOf(goal, today) == GoalStatus.Closed
                ? "This space has closed, so it can no longer be changed."
                : "This space isn't open yet.");
        }

        var itemKey = "";
        switch (goal.Kind)
        {
            case GoalKind.Checklist:
                if (request.Item is null || !goal.Items!.Contains(request.Item) || request.Done is null)
                    return Bad("Send the item and whether it is done.");
                itemKey = request.Item;
                break;
            case GoalKind.Counter:
                if (request.Delta is null or 0) return Bad("Send how much to add or remove.");
                break;
            default:
                if (request.Done is null) return Bad("Send whether it is done.");
                break;
        }

        // Each change is one statement, so the database applies taps that arrive together one after
        // another. Reading the row, changing it here and saving it would let them overwrite each other.
        var now = clock.GetUtcNow().UtcDateTime;
        // Every message is about something counted, so a count cannot drop below its messages.
        var least = goal.Messages ? "(SELECT COUNT(*) FROM Messages WHERE PersonId = {0} AND GoalId = {1})" : "0";
        var key = $"{ownerColumn} = {{0}} AND GoalId = {{1}} AND ItemKey = {{2}}";
#pragma warning disable EF1002 // Only the fixed table and column names are interpolated; every value is a parameter.
        if (goal.Kind == GoalKind.Counter)
        {
            await db.Database.ExecuteSqlRawAsync($$"""
                INSERT INTO {{table}} ({{ownerColumn}}, GoalId, ItemKey, Count, UpdatedUtc)
                VALUES ({0}, {1}, {2}, MAX(0, MIN({{MaxCount}}, {3})), {4})
                ON CONFLICT ({{ownerColumn}}, GoalId, ItemKey) DO UPDATE SET
                    Count = MAX({{least}}, MIN({{MaxCount}}, Count + {3})),
                    UpdatedUtc = excluded.UpdatedUtc
                """, [ownerId, goal.Id, itemKey, request.Delta!.Value, now], ct);
        }
        else if (request.Done!.Value)
        {
            await db.Database.ExecuteSqlRawAsync($$"""
                INSERT INTO {{table}} ({{ownerColumn}}, GoalId, ItemKey, Count, UpdatedUtc)
                VALUES ({0}, {1}, {2}, 1, {3})
                ON CONFLICT ({{ownerColumn}}, GoalId, ItemKey) DO UPDATE SET Count = 1, UpdatedUtc = excluded.UpdatedUtc
                """, [ownerId, goal.Id, itemKey, now], ct);
        }
        else
        {
            await db.Database.ExecuteSqlRawAsync($"UPDATE {table} SET Count = 0 WHERE {key}", [ownerId, goal.Id, itemKey], ct);
        }

        // A row at zero says nothing, so it is not kept.
        await db.Database.ExecuteSqlRawAsync($"DELETE FROM {table} WHERE {key} AND Count <= 0", [ownerId, goal.Id, itemKey], ct);
#pragma warning restore EF1002
        return null;
    }

    /// <summary>One line of plain text: line breaks, control characters and runs of spaces become single spaces.</summary>
    private static string Tidy(string? text) => string.Join(' ',
        new string((text ?? "").Select(c => char.IsControl(c) ? ' ' : c).ToArray())
            .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    private static IResult Bad(string message) => Results.BadRequest(new { error = "invalid", message });
}
