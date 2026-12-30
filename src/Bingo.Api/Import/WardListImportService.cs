using Bingo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Import;

public sealed record WardListImportSettings(string Directory);

/// <summary>
/// Imports the ward list from the import folder once the app is running.
///
/// It must not run during startup. App Service gives a container a few minutes to start answering,
/// and importing a whole ward can take longer than that on a small server: the container
/// was stopped for being slow, started again, and began the same import from the top. Here the
/// site comes up first and the list fills in behind it, and a failure is logged, not fatal.
/// </summary>
public sealed class WardListImportService(
    IServiceScopeFactory scopes,
    WardListImportSettings settings,
    ILogger<WardListImportService> logger) : BackgroundService
{
    /// <summary>
    /// People are found by first and last name. Anyone stored without a last name, from a list
    /// imported before that was required, cannot be found, so the log says how many there are.
    /// </summary>
    private async Task WarnAboutPeopleWithoutLastNamesAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<BingoDb>();
        var count = await db.People.CountAsync(p => p.LastName == "", ct);
        if (count > 0)
            logger.LogWarning("{Count} people have no last name and cannot be found by the name search. Their household can re-add them with one.", count);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Hand control back straight away so the rest of startup is not held up.
        await Task.Yield();

        try
        {
            await WarnAboutPeopleWithoutLastNamesAsync(stoppingToken);

            var directory = settings.Directory;

            // The folder is created so there is somewhere obvious to put the files, and the names are
            // matched without regard to case: "Households.csv" is a different file from "households.csv" on Linux.
            Directory.CreateDirectory(directory);
            var waiting = Directory.EnumerateFiles(directory).ToList();
            string? Find(string name) => waiting.FirstOrDefault(f => string.Equals(Path.GetFileName(f), name, StringComparison.OrdinalIgnoreCase));
            var householdsCsv = Find(CsvImporter.HouseholdsFile);
            var peopleCsv = Find(CsvImporter.PeopleFile);

            if (householdsCsv is null || peopleCsv is null)
            {
                if (waiting.Count == 0)
                {
                    logger.LogInformation("Ward list import: no files waiting in {Directory}.", directory);
                }
                else
                {
                    // Say what was found, so a misnamed file is obvious from the log alone.
                    logger.LogWarning("Ward list import: nothing imported. {Directory} needs both {HouseholdsFile} and {PeopleFile} but holds: {Found}.",
                        directory, CsvImporter.HouseholdsFile, CsvImporter.PeopleFile, string.Join(", ", waiting.Select(Path.GetFileName)));
                }
                return;
            }

            logger.LogInformation("Ward list import: reading {Directory}.", directory);
            using var scope = scopes.CreateScope();
            var importer = scope.ServiceProvider.GetRequiredService<CsvImporter>();
            var result = await importer.ImportAsync(
                await File.ReadAllTextAsync(householdsCsv, stoppingToken),
                await File.ReadAllTextAsync(peopleCsv, stoppingToken),
                stoppingToken);

            logger.LogInformation("Ward list import from {Directory}: {Households} households and {People} people added.",
                directory, result.HouseholdsAdded, result.PeopleAdded);
            foreach (var problem in result.Problems) logger.LogWarning("Ward list import: {Problem}", problem);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            logger.LogInformation("Ward list import: stopped because the app is shutting down. It will carry on at the next start.");
        }
        catch (Exception error)
        {
            // The site stays up without the list; the log says why it did not load.
            logger.LogError(error, "Ward list import failed.");
        }
    }
}
