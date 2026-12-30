using Bingo.Api.Auth;
using Bingo.Api.Data;
using Bingo.Api.Goals;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Endpoints;

public sealed record SignInRequest(string? Kind, int Id, string? Pin);
public sealed record ChangePinRequest(string? CurrentPin, string? Pin);
public sealed record SessionInfo(string Kind, int HouseholdId, int? PersonId, string DisplayName);
public sealed record CreateHouseholdRequest(string? CreationCode, string? HouseholdName, string? HouseholdPin, string? FirstName, string? LastName, string? Pin);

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
                var household = await db.Households.AsNoTracking().FirstOrDefaultAsync(h => h.Id == request.Id, ct);
                if (household is null) return WrongPin();
                check = await pins.CheckHouseholdAsync(db, household.Id, request.Pin!, ct);
                user = new SessionUser(SessionUser.HouseholdKind, household.Id, null, household.PinVersion);
                displayName = household.Name;
            }
            else if (request.Kind == SessionUser.PersonKind)
            {
                var person = await db.People.AsNoTracking().FirstOrDefaultAsync(p => p.Id == request.Id, ct);
                if (person is null) return WrongPin();
                check = await pins.CheckPersonAsync(db, person.Id, request.Pin!, ct);
                user = new SessionUser(SessionUser.PersonKind, person.HouseholdId, person.Id, person.PinVersion);
                displayName = $"{ShownName.First(person.FirstName, person.AddedInApp)} {person.LastName}".Trim();
            }
            else return WrongPin();

            if (check == PinCheck.Locked) return Locked();
            if (check == PinCheck.Wrong) return WrongPin();

            await SignInAsync(http, user);
            return Results.Ok(new SessionInfo(user.Kind, user.HouseholdId, user.PersonId, displayName));
        }).RequireRateLimiting(RateLimits.SignIn);

        // For someone the ward list missed entirely: with the creation code they set up a household,
        // themselves as its first person, and both PINs, and are signed in as that person.
        api.MapPost("/households", async (
            CreateHouseholdRequest request, BingoDb db, HouseholdCreation creation, TimeProvider clock, HttpContext http, CancellationToken ct) =>
        {
            if (!creation.Enabled) return Results.NotFound();

            if (RefuseCode(creation, request.CreationCode, http) is { } refusal) return refusal;

            var householdName = (request.HouseholdName ?? "").Trim();
            var firstName = (request.FirstName ?? "").Trim();
            var lastName = (request.LastName ?? "").Trim();
            if (householdName.Length is 0 or > 100) return Invalid("Enter a name for the household.");
            if (firstName.Length is 0 or > 50) return Invalid("Enter your first name.");
            if (lastName.Length is 0 or > 50) return Invalid("Enter your last name.");
            if (!PinService.IsValidPin(request.HouseholdPin) || !PinService.IsValidPin(request.Pin)) return Invalid("A PIN is four digits.");

            if (await db.Households.AnyAsync(h => h.Name == householdName, ct))
                return Invalid("A household with that name already exists. Someone in it can add you from the household card.");

            var household = new Household { Name = householdName, PinHash = PinService.Hash(request.HouseholdPin!), CreatedInApp = true };
            var person = new Person
            {
                FirstName = firstName,
                LastName = lastName,
                PinHash = PinService.Hash(request.Pin!),
                AddedInApp = true,
                CreatedUtc = clock.GetUtcNow().UtcDateTime,
            };
            household.People.Add(person);
            db.Households.Add(household);
            await db.SaveChangesAsync(ct);

            var user = new SessionUser(SessionUser.PersonKind, household.Id, person.Id, person.PinVersion);
            await SignInAsync(http, user);
            return Results.Ok(new SessionInfo(user.Kind, user.HouseholdId, user.PersonId, $"{firstName} {lastName}"));
        }).RequireRateLimiting(RateLimits.SignIn);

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
        // The current PIN is asked for again, and changing it signs out every other device.
        api.MapPut("/pin", async (ChangePinRequest request, HttpContext http, BingoDb db, PinService pins, CancellationToken ct) =>
        {
            var user = SessionUser.From(http.User)!;
            if (!PinService.IsValidPin(request.Pin))
                return Results.BadRequest(new { error = "invalid_pin", message = "A PIN is four digits." });
            if (!PinService.IsValidPin(request.CurrentPin)) return WrongCurrentPin();

            var check = user.PersonId is { } personId
                ? await pins.CheckPersonAsync(db, personId, request.CurrentPin!, ct)
                : await pins.CheckHouseholdAsync(db, user.HouseholdId, request.CurrentPin!, ct);
            if (check == PinCheck.Locked) return Locked();
            if (check == PinCheck.Wrong) return WrongCurrentPin();

            var hash = PinService.Hash(request.Pin!);
            int? version;
            if (user.PersonId is { } id)
            {
                await db.People.Where(p => p.Id == id).ExecuteUpdateAsync(set => set
                    .SetProperty(p => p.PinHash, hash)
                    .SetProperty(p => p.PinVersion, p => p.PinVersion + 1), ct);
                version = await db.People.Where(p => p.Id == id).Select(p => (int?)p.PinVersion).FirstOrDefaultAsync(ct);
            }
            else
            {
                await db.Households.Where(h => h.Id == user.HouseholdId).ExecuteUpdateAsync(set => set
                    .SetProperty(h => h.PinHash, hash)
                    .SetProperty(h => h.PinVersion, h => h.PinVersion + 1), ct);
                version = await db.Households.Where(h => h.Id == user.HouseholdId).Select(h => (int?)h.PinVersion).FirstOrDefaultAsync(ct);
            }
            if (version is null) return Results.Unauthorized();

            // Keep this device signed in under the new PIN.
            await SignInAsync(http, user with { PinVersion = version.Value });
            return Results.NoContent();
        }).RequireAuthorization().RequireRateLimiting(RateLimits.SignIn);
    }

    /// <summary>
    /// Runs on every request that carries a session cookie. The cookie is refused when the person or
    /// household is gone, or when the PIN has changed since it was issued.
    /// </summary>
    public static async Task ValidateAsync(CookieValidatePrincipalContext context)
    {
        var user = SessionUser.From(context.Principal);
        var db = context.HttpContext.RequestServices.GetRequiredService<BingoDb>();
        var ct = context.HttpContext.RequestAborted;

        int? currentVersion = user switch
        {
            null => null,
            { PersonId: { } personId } => await db.People.Where(p => p.Id == personId).Select(p => (int?)p.PinVersion).FirstOrDefaultAsync(ct),
            _ => await db.Households.Where(h => h.Id == user.HouseholdId).Select(h => (int?)h.PinVersion).FirstOrDefaultAsync(ct),
        };

        if (user is null || currentVersion != user.PinVersion)
        {
            context.RejectPrincipal();
            await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        }
    }

    /// <summary>
    /// Checks the creation code, for everything that asks for it, so wrong tries anywhere count
    /// toward the same pause. Returns the refusal, or null when the code is right.
    /// </summary>
    internal static IResult? RefuseCode(HouseholdCreation creation, string? code, HttpContext http) =>
        creation.Check(code, http.Connection.RemoteIpAddress?.ToString() ?? "unknown") switch
        {
            CreationCodeCheck.Ok => null,
            CreationCodeCheck.Paused => Results.Json(new { error = "paused", message = "Too many wrong codes. Try again in a few minutes." }, statusCode: StatusCodes.Status429TooManyRequests),
            _ => Results.Json(new { error = "wrong_code", message = "That creation code isn't right." }, statusCode: StatusCodes.Status403Forbidden),
        };

    private static Task SignInAsync(HttpContext http, SessionUser user) =>
        http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, user.ToPrincipal(),
            new AuthenticationProperties { IsPersistent = true });

    // The same answer whether the name or the PIN was wrong.
    private static IResult WrongPin() =>
        Results.Json(new { error = "wrong_pin", message = "That PIN doesn't match." }, statusCode: StatusCodes.Status401Unauthorized);

    private static IResult Invalid(string message) => Results.BadRequest(new { error = "invalid", message });

    private static IResult WrongCurrentPin() =>
        Results.BadRequest(new { error = "wrong_pin", message = "That isn't the current PIN." });

    private static IResult Locked() =>
        Results.Json(new { error = "locked", message = "Too many wrong PINs. Try again in a few minutes." }, statusCode: StatusCodes.Status429TooManyRequests);

    private static async Task<SessionInfo?> DescribeAsync(SessionUser? user, BingoDb db, CancellationToken ct)
    {
        if (user is null) return null;
        if (user.PersonId is { } personId)
        {
            var person = await db.People.AsNoTracking().FirstOrDefaultAsync(p => p.Id == personId, ct);
            return person is null ? null : new SessionInfo(user.Kind, person.HouseholdId, person.Id, $"{ShownName.First(person.FirstName, person.AddedInApp)} {person.LastName}".Trim());
        }
        var household = await db.Households.AsNoTracking().FirstOrDefaultAsync(h => h.Id == user.HouseholdId, ct);
        return household is null ? null : new SessionInfo(user.Kind, household.Id, null, household.Name);
    }
}
