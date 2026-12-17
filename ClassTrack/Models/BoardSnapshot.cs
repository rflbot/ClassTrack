using System.ComponentModel.DataAnnotations;

namespace ClassTrack.Models
{
    public class BoardSnapshot
    {
        public int Id { get; set; }

        [Required]
        public int LectureId { get; set; }
        public Lecture? Lecture { get; set; }

        [Required]
        [StringLength(300)]
        public string ImagePath { get; set; } = string.Empty;

        [Range(0, 86400)]
        public int TimestampSeconds { get; set; }

        public string? OcrText { get; set; }

        [StringLength(200)]
        public string? Caption { get; set; }
    }
}