using Bingo.Api.Auth;
using Bingo.Api.Data;
using Bingo.Api.Goals;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Endpoints;

/// <summary>Item is for checklists, Done for checks and checklist items, Delta for counters.</summary>
public sealed record ProgressRequest(string? Item, bool? Done, int? Delta);
public sealed record AddMemberRequest(string? FirstName, string? LastName, string? Pin);

public static class HouseholdEndpoints
{
    public const int MaxMembers = 20;
    public const int MaxCount = 100_000;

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
            if (goal.Kind == GoalKind.Counter)
            {
                var delta = request.Delta!.Value;
                await db.Database.ExecuteSqlAsync($"""
                    INSERT INTO Progress (PersonId, GoalId, ItemKey, Count, UpdatedUtc)
                    VALUES ({personId}, {goalId}, {itemKey}, MAX(0, MIN({MaxCount}, {delta})), {now})
                    ON CONFLICT (PersonId, GoalId, ItemKey) DO UPDATE SET
                        Count = MAX(0, MIN({MaxCount}, Count + {delta})),
                        UpdatedUtc = excluded.UpdatedUtc
                    """, ct);
            }
            else if (request.Done!.Value)
            {
                await db.Database.ExecuteSqlAsync($"""
                    INSERT INTO Progress (PersonId, GoalId, ItemKey, Count, UpdatedUtc)
                    VALUES ({personId}, {goalId}, {itemKey}, 1, {now})
                    ON CONFLICT (PersonId, GoalId, ItemKey) DO UPDATE SET Count = 1, UpdatedUtc = excluded.UpdatedUtc
                    """, ct);
            }
            else
            {
                await db.Database.ExecuteSqlAsync(
                    $"UPDATE Progress SET Count = 0 WHERE PersonId = {personId} AND GoalId = {goalId} AND ItemKey = {itemKey}", ct);
            }

            // A row at zero says nothing, so it is not kept.
            await db.Database.ExecuteSqlAsync(
                $"DELETE FROM Progress WHERE PersonId = {personId} AND GoalId = {goalId} AND ItemKey = {itemKey} AND Count <= 0", ct);

            return Results.Ok(await cards.GetHouseholdAsync(user.HouseholdId, ct));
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

    private static IResult Bad(string message) => Results.BadRequest(new { error = "invalid", message });
}
