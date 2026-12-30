using System.Net.Http.Json;
using Bingo.Api.Endpoints;

namespace Bingo.Api.Tests;

public class WardListImportTests
{
    [Fact]
    public async Task A_ward_list_left_in_the_import_folder_is_loaded_once_the_app_is_running()
    {
        using var app = new BingoApp().WithWardListWaiting();
        var client = app.CreateClient();

        // The import runs behind the running site, so the names appear shortly after it starts.
        DirectoryEntry[] found = [];
        for (var attempt = 0; attempt < 100 && found.Length < 3; attempt++)
        {
            found = (await client.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=jens"))!;
            if (found.Length < 3) await Task.Delay(100);
        }

        Assert.Equal(["Jensen household", "Jensen, Marta", "Jensen, Sam"], found.Select(f => f.Name));
    }
}
