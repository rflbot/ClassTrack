using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ClassTrack.Migrations
{
    /// <inheritdoc />
    public partial class AddVideoTranscript : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "TranscriptText",
                table: "VideoNotes",
                type: "nvarchar(max)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "TranscriptText",
                table: "VideoNotes");
        }
    }
}
