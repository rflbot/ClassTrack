using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Identity;

namespace ClassTrack.Models
{
    public class ApplicationUser : IdentityUser
    {
        [Required]
        [StringLength(100)]
        [Display(Name = "Full Name")]
        public string FullName { get; set; } = string.Empty;

        [StringLength(20)]
        public string ThemePreference { get; set; } = "light";

        [StringLength(7)]
        public string AccentColor { get; set; } = "#4F46E5";

        [Range(0.5, 2.0)]
        public double DefaultPlaybackSpeed { get; set; } = 1.0;

        public bool AutoRunOcr { get; set; } = false;

        public ICollection<Course> Courses { get; set; } = new List<Course>();
        public ICollection<Lecture> Lectures { get; set; } = new List<Lecture>();
        public ICollection<VideoNote> VideoNotes { get; set; } = new List<VideoNote>();
    }
}