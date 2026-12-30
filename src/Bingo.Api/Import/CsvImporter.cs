using System.Text;
using Bingo.Api.Auth;
using Bingo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Import;

public sealed record ImportResult(int HouseholdsAdded, int PeopleAdded, List<string> Problems);

/// <summary>
/// Loads the ward list from two CSV files:
///   households.csv  Household,Pin
///   people.csv      Household,FirstName,LastName,Pin
/// Only missing households and people are added, so running it again never resets a PIN
/// someone has changed or touches progress.
///
/// A whole ward is several hundred rows, so the work is saved every few rows: if the app stops
/// partway, the next run picks up where this one left off.
/// </summary>
public sealed class CsvImporter(BingoDb db, TimeProvider clock)
{
    public const string HouseholdsFile = "households.csv";
    public const string PeopleFile = "people.csv";
    private const int SaveEvery = 25;

    public async Task<ImportResult> ImportAsync(string householdsCsv, string peopleCsv, CancellationToken ct = default)
    {
        var problems = new List<string>();
        var householdRows = Read(householdsCsv, ["household", "pin"], HouseholdsFile, problems);
        var peopleRows = Read(peopleCsv, ["household", "firstname", "lastname", "pin"], PeopleFile, problems);

        var households = await db.Households.Include(h => h.People).ToListAsync(ct);
        var byName = households.ToDictionary(h => h.Name, StringComparer.OrdinalIgnoreCase);
        int householdsAdded = 0, peopleAdded = 0, unsaved = 0;

        async Task SaveSomeAsync()
        {
            if (++unsaved < SaveEvery) return;
            await db.SaveChangesAsync(ct);
            unsaved = 0;
        }

        foreach (var (line, row) in householdRows)
        {
            var name = row["household"];
            if (name.Length == 0) { problems.Add($"{HouseholdsFile} line {line}: household name is blank."); continue; }
            if (byName.TryGetValue(name, out var existing))
            {
                // Someone made a household with this name from the sign-in page. It is theirs, and it
                // may not be this family at all, so nothing from the list is added to it.
                if (existing.CreatedInApp)
                    problems.Add($"{HouseholdsFile} line {line}: a household named \"{name}\" was created in the app, so this row and its people were skipped. Give the row a different name to import it.");
                continue;
            }
            if (!PinService.IsValidPin(row["pin"])) { problems.Add($"{HouseholdsFile} line {line}: PIN for \"{name}\" must be four digits."); continue; }

            var household = new Household { Name = name, PinHash = PinService.Hash(row["pin"]) };
            db.Households.Add(household);
            byName[name] = household;
            householdsAdded++;
            await SaveSomeAsync();
        }

        foreach (var (line, row) in peopleRows)
        {
            var first = row["firstname"];
            var last = row["lastname"];
            if (first.Length == 0) { problems.Add($"{PeopleFile} line {line}: first name is blank."); continue; }
            // People are found by first and last name, so someone without a last name could never sign in.
            if (last.Length == 0) { problems.Add($"{PeopleFile} line {line}: last name for {first} is blank."); continue; }
            if (!byName.TryGetValue(row["household"], out var household))
            {
                problems.Add($"{PeopleFile} line {line}: household \"{row["household"]}\" is not in {HouseholdsFile}.");
                continue;
            }
            if (household.CreatedInApp) continue;
            if (household.People.Any(p => Same(p.FirstName, first) && Same(p.LastName, last))) continue;
            if (!PinService.IsValidPin(row["pin"])) { problems.Add($"{PeopleFile} line {line}: PIN for {first} {last} must be four digits."); continue; }

            household.People.Add(new Person
            {
                FirstName = first,
                LastName = last,
                PinHash = PinService.Hash(row["pin"]),
                CreatedUtc = clock.GetUtcNow().UtcDateTime,
            });
            peopleAdded++;
            await SaveSomeAsync();
        }

        await db.SaveChangesAsync(ct);
        return new ImportResult(householdsAdded, peopleAdded, problems);
    }

    private static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>Reads rows keyed by normalized header ("First Name" and "first_name" both become "firstname").</summary>
    private static List<(int Line, Dictionary<string, string> Row)> Read(string csv, string[] required, string file, List<string> problems)
    {
        var rows = new List<(int, Dictionary<string, string>)>();
        var records = Parse(csv);
        if (records.Count == 0) { problems.Add($"{file}: the file is empty."); return rows; }

        var header = records[0].Select(h => new string(h.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant()).ToList();
        var missing = required.Where(r => !header.Contains(r)).ToList();
        if (missing.Count > 0)
        {
            problems.Add($"{file}: missing column(s) {string.Join(", ", missing)}.");
            return rows;
        }

        for (var i = 1; i < records.Count; i++)
        {
            var fields = records[i];
            if (fields.All(string.IsNullOrWhiteSpace)) continue;
            var row = new Dictionary<string, string>();
            for (var c = 0; c < header.Count; c++)
                row[header[c]] = c < fields.Count ? fields[c].Trim() : "";
            rows.Add((i + 1, row));
        }
        return rows;
    }

    /// <summary>A small RFC 4180 parser: quoted fields, doubled quotes, commas and newlines inside quotes.</summary>
    private static List<List<string>> Parse(string csv)
    {
        var records = new List<List<string>>();
        var record = new List<string>();
        var field = new StringBuilder();
        var quoted = false;
        csv = csv.TrimStart('\uFEFF');

        for (var i = 0; i < csv.Length; i++)
        {
            var ch = csv[i];
            if (quoted)
            {
                if (ch == '"' && i + 1 < csv.Length && csv[i + 1] == '"') { field.Append('"'); i++; }
                else if (ch == '"') quoted = false;
                else field.Append(ch);
            }
            else if (ch == '"') quoted = true;
            else if (ch == ',') { record.Add(field.ToString()); field.Clear(); }
            else if (ch == '\n' || ch == '\r')
            {
                if (ch == '\r' && i + 1 < csv.Length && csv[i + 1] == '\n') i++;
                record.Add(field.ToString()); field.Clear();
                records.Add(record); record = [];
            }
            else field.Append(ch);
        }
        if (field.Length > 0 || record.Count > 0) { record.Add(field.ToString()); records.Add(record); }
        return records;
    }
}
