using Bingo.Api.Auth;
using Bingo.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Endpoints;

public sealed record SignInRequest(string? Kind, int Id, string? Pin);
public sealed record ChangePinRequest(string? Pin);
public sealed record SessionInfo(string Kind, int HouseholdId, int? PersonId, string DisplayName);

public static class SessionEndpoints
{
    public static void MapSessionEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapPost("/session", async (SignInRequest request, BingoDb db, PinService pins, HttpContext http, CancellationToken ct) =>
        {
            if (!PinService.IsValidPin(request.Pin)) return WrongPin();

            SessionUser user;
            PinCheck check;
            string displayName;

            if (request.Kind == SessionUser.HouseholdKind)
            {
                var household = await db.Households.FirstOrDefaultAsync(h => h.Id == request.Id, ct);
                if (household is null) return WrongPin();
                int failed = household.FailedPinAttempts; DateTime? locked = household.LockedUntilUtc;
                check = pins.Check(request.Pin!, household.PinHash, ref failed, ref locked);
                household.FailedPinAttempts = failed; household.LockedUntilUtc = locked;
                user = new SessionUser(SessionUser.HouseholdKind, household.Id, null);
                displayName = household.Name;
            }
            else if (request.Kind == SessionUser.PersonKind)
            {
                var person = await db.People.FirstOrDefaultAsync(p => p.Id == request.Id, ct);
                if (person is null) return WrongPin();
                int failed = person.FailedPinAttempts; DateTime? locked = person.LockedUntilUtc;
                check = pins.Check(request.Pin!, person.PinHash, ref failed, ref locked);
                person.FailedPinAttempts = failed; person.LockedUntilUtc = locked;
                user = new SessionUser(SessionUser.PersonKind, person.HouseholdId, person.Id);
                displayName = $"{person.FirstName} {person.LastName}".Trim();
            }
            else return WrongPin();

            await db.SaveChangesAsync(ct);

            if (check == PinCheck.Locked)
                return Results.Json(new { error = "locked", message = "Too many wrong PINs. Try again in a few minutes." }, statusCode: StatusCodes.Status429TooManyRequests);
            if (check == PinCheck.Wrong) return WrongPin();

            await http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, user.ToPrincipal(),
                new AuthenticationProperties { IsPersistent = true });
            return Results.Ok(new SessionInfo(user.Kind, user.HouseholdId, user.PersonId, displayName));
        }).RequireRateLimiting(RateLimits.Lookups);

        api.MapGet("/session", async (HttpContext http, BingoDb db, CancellationToken ct) =>
        {
            // "Nobody is signed in" is a normal answer for a page load, not an error: 204, no body.
            var info = await DescribeAsync(SessionUser.From(http.User), db, ct);
            return info is null ? Results.NoContent() : Results.Ok(info);
        });

        api.MapDelete("/session", async (HttpContext http) =>
        {
            await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        });

        // A person changes their own PIN; a household session changes the household's.
        api.MapPut("/pin", async (ChangePinRequest request, HttpContext http, BingoDb db, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            if (!PinService.IsValidPin(request.Pin))
                return Results.BadRequest(new { error = "invalid_pin", message = "A PIN is four digits." });

            var hash = PinService.Hash(request.Pin!);
            if (user.PersonId is { } personId)
            {
                var person = await db.People.FirstOrDefaultAsync(p => p.Id == personId, ct);
                if (person is null) return Results.Unauthorized();
                person.PinHash = hash;
            }
            else
            {
                var household = await db.Households.FirstOrDefaultAsync(h => h.Id == user.HouseholdId, ct);
                if (household is null) return Results.Unauthorized();
                household.PinHash = hash;
            }
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();
    }

    // The same answer whether the name or the PIN was wrong, so the response gives nothing away.
    private static IResult WrongPin() =>
        Results.Json(new { error = "wrong_pin", message = "That PIN doesn't match." }, statusCode: StatusCodes.Status401Unauthorized);

    private static async Task<SessionInfo?> DescribeAsync(SessionUser? user, BingoDb db, CancellationToken ct)
    {
        if (user is null) return null;
        if (user.PersonId is { } personId)
        {
            var person = await db.People.AsNoTracking().FirstOrDefaultAsync(p => p.Id == personId, ct);
            return person is null ? null : new SessionInfo(user.Kind, person.HouseholdId, person.Id, $"{person.FirstName} {person.LastName}".Trim());
        }
        var household = await db.Households.AsNoTracking().FirstOrDefaultAsync(h => h.Id == user.HouseholdId, ct);
        return household is null ? null : new SessionInfo(user.Kind, household.Id, null, household.Name);
    }
}
