using System.ComponentModel.DataAnnotations;

namespace ClassTrack.Models
{
    public class VideoNote : StudyRecord
    {
        [Required]
        [StringLength(300)]
        public string VideoPath { get; set; } = string.Empty;

        [StringLength(300)]
        public string? ThumbnailPath { get; set; }

        public string? TranscriptText { get; set; }

        public override string RecordType => "Video Clip";
    }
}