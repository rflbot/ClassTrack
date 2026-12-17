using System.ComponentModel.DataAnnotations;

namespace ClassTrack.ViewModels
{
    public class CourseViewModel
    {
        public int Id { get; set; }

        [Required(ErrorMessage = "Course code is required.")]
        [StringLength(20, ErrorMessage = "Course code cannot exceed 20 characters.")]
        [Display(Name = "Course Code")]
        public string Code { get; set; } = string.Empty;

        [Required(ErrorMessage = "Course title is required.")]
        [StringLength(120, ErrorMessage = "Course title cannot exceed 120 characters.")]
        [Display(Name = "Course Title")]
        public string Title { get; set; } = string.Empty;

        [Required]
        [RegularExpression("^#([A-Fa-f0-9]{6})$", ErrorMessage = "Select a valid hex color.")]
        [Display(Name = "Badge Color")]
        public string ColorHex { get; set; } = "#4F46E5";
    }
}