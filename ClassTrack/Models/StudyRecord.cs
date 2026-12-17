using System.ComponentModel.DataAnnotations;

namespace ClassTrack.Models
{
    public abstract class StudyRecord
    {
        public int Id { get; set; }

        [Required(ErrorMessage = "Title is required.")]
        [StringLength(150)]
        public string Title { get; set; } = string.Empty;

        [Range(0, 86400)]
        public int DurationSeconds { get; set; }

        public string? Notes { get; set; }

        public bool IsPinned { get; set; } = false;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        [Display(Name = "Course")]
        public int? CourseId { get; set; }
        public Course? Course { get; set; }

        [Required]
        public string UserId { get; set; } = string.Empty;
        public ApplicationUser? User { get; set; }

        public abstract string RecordType { get; }

        public string GetFormattedDuration()
        {
            var ts = TimeSpan.FromSeconds(DurationSeconds);
            return ts.TotalHours >= 1 ? ts.ToString(@"hh\:mm\:ss") : ts.ToString(@"mm\:ss");
        }
    }
}