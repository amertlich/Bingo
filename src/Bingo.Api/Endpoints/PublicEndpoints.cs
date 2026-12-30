using System.Reflection;
using Bingo.Api.Auth;
using Bingo.Api.Data;
using Bingo.Api.Goals;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Endpoints;

/// <summary>One result of the name search. Detail is the household a person belongs to, to tell namesakes apart.</summary>
public sealed record DirectoryEntry(string Kind, int Id, string Name, string? Detail = null);

public sealed record TakedownRequest(string? Code);

/// <summary>What anyone can see without signing in: the card, anonymous ward totals, the messages people
/// chose to write, and the name search.</summary>
public static class PublicEndpoints
{
    public const int MaxSearchLength = 100;
    public const int MaxSearchResults = 8;

    /// <summary>The build that is running, as "version+commit". Read once, when the app starts.</summary>
    private static readonly string RunningVersion =
        typeof(PublicEndpoints).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "unknown";

    public static void MapPublicEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/card", (CardService cards) => cards.GetCard());

        api.MapGet("/stats", (CardService cards, CancellationToken ct) => cards.GetWardStatsAsync(ct));

        // What people wrote about a goal that takes messages, for the lanterns. Only someone signed
        // in is sent any names.
        api.MapGet("/goals/{goalId}/messages", async (
            string goalId, HttpContext http, GoalCatalog catalog, CardService cards, CancellationToken ct) =>
        {
            if (catalog.Find(goalId) is not { Messages: true }) return Results.NotFound();
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(await cards.GetMessagesAsync(goalId, SessionUser.From(http.User) is not null, ct));
        });

        // Takes down any household's message, for whoever knows the code that also creates
        // households. The act it was about stays counted.
        api.MapPost("/messages/{messageId:int}/takedown", async (
            int messageId, TakedownRequest request, HttpContext http, BingoDb db, HouseholdCreation creation,
            ILoggerFactory loggers, CancellationToken ct) =>
        {
            if (!creation.Enabled) return Results.NotFound();
            if (SessionEndpoints.RefuseCode(creation, request.Code, http) is { } refusal) return refusal;

            // Already gone is as good as taken down.
            var removed = await db.Messages.Where(m => m.Id == messageId).ExecuteDeleteAsync(ct);
            if (removed > 0) loggers.CreateLogger("Bingo.Messages").LogInformation("Message {MessageId} was taken down with the code.", messageId);
            return Results.NoContent();
        }).RequireRateLimiting(RateLimits.SignIn);

        // Says which build the running app is, so a deploy can be confirmed from outside.
        api.MapGet("/version", () => new { version = RunningVersion });

        // The search answers a full name and nothing less: a first and a last name, typed and
        // submitted. It returns that person and their household, so the page never lists people the
        // searcher did not already know. A household can also be found by its exact name.
        api.MapGet("/directory", async (string? q, BingoDb db, CancellationToken ct) =>
        {
            if (q is null || q.Length > MaxSearchLength) return Results.Ok(Array.Empty<DirectoryEntry>());
            var typed = NameMatcher.Words(q);
            if (typed.Length < NameMatcher.MinimumWords) return Results.Ok(Array.Empty<DirectoryEntry>());

            // The whole ward is a few hundred rows, so the matching is done here, where it can
            // ignore accents, punctuation and word order.
            var households = await db.Households.AsNoTracking().Select(h => new { h.Id, h.Name }).ToListAsync(ct);
            var everyone = await db.People.AsNoTracking().ToListAsync(ct);
            var people = everyone
                .Where(p => NameMatcher.IsPerson(typed, p.FirstName, p.LastName))
                .OrderBy(p => p.LastName).ThenBy(p => p.FirstName)
                .Take(MaxSearchResults)
                .ToList();

            var householdNames = households.ToDictionary(h => h.Id, h => h.Name);
            var theirHouseholds = people.Select(p => p.HouseholdId).ToHashSet();

            // Worked out from the whole household, so someone found alone is still told apart from a namesake.
            var firstNames = ShownName.FirstNames(everyone.Where(p => theirHouseholds.Contains(p.HouseholdId)));
            var entries = people
                .Select(p => new DirectoryEntry("person", p.Id, $"{firstNames[p.Id]} {p.LastName}".Trim(), householdNames.GetValueOrDefault(p.HouseholdId)))
                .Concat(households
                    .Where(h => theirHouseholds.Contains(h.Id) || NameMatcher.IsHousehold(typed, h.Name))
                    .OrderBy(h => h.Name)
                    .Take(MaxSearchResults)
                    .Select(h => new DirectoryEntry("household", h.Id, h.Name)));
            return Results.Ok(entries);
        }).RequireRateLimiting(RateLimits.Search);
    }
}

/// <summary>
/// Limits per address. They are separate because a whole congregation can sit behind one address
/// (the meetinghouse Wi-Fi): searching fires a request for most keystrokes, signing in fires one.
/// </summary>
public static class RateLimits
{
    public const string Search = "search";
    public const string SignIn = "signin";
}
