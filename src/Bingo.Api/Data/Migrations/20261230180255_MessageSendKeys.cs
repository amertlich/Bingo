using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Bingo.Api.Data.Migrations;

/// <inheritdoc />
public partial class _20261230180255_MessageSendKeys : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(
            name: "IX_Messages_PersonId",
            table: "Messages");

        migrationBuilder.AddColumn<string>(
            name: "SendKey",
            table: "Messages",
            type: "TEXT",
            maxLength: 40,
            nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_Messages_PersonId_SendKey",
            table: "Messages",
            columns: new[] { "PersonId", "SendKey" },
            unique: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(
            name: "IX_Messages_PersonId_SendKey",
            table: "Messages");

        migrationBuilder.DropColumn(
            name: "SendKey",
            table: "Messages");

        migrationBuilder.CreateIndex(
            name: "IX_Messages_PersonId",
            table: "Messages",
            column: "PersonId");
    }
}
