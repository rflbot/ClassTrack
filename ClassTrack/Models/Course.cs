using System.ComponentModel.DataAnnotations;

namespace ClassTrack.Models
{
    public class Course
    {
        public int Id { get; set; }

        [Required(ErrorMessage = "Course code is required.")]
        [StringLength(20)]
        [Display(Name = "Course Code")]
        public string Code { get; set; } = string.Empty;

        [Required(ErrorMessage = "Course title is required.")]
        [StringLength(120)]
        [Display(Name = "Course Title")]
        public string Title { get; set; } = string.Empty;

        [StringLength(7)]
        [Display(Name = "Badge Color")]
        public string ColorHex { get; set; } = "#4F46E5";

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        [Required]
        public string UserId { get; set; } = string.Empty;
        public ApplicationUser? User { get; set; }

        public ICollection<Lecture> Lectures { get; set; } = new List<Lecture>();
        public ICollection<VideoNote> VideoNotes { get; set; } = new List<VideoNote>();
    }
}