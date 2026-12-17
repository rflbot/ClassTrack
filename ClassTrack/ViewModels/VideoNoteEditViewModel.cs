using System.ComponentModel.DataAnnotations;

namespace ClassTrack.ViewModels
{
    public class VideoNoteEditViewModel
    {
        public int Id { get; set; }

        [Required(ErrorMessage = "Video title is required.")]
        [StringLength(150, ErrorMessage = "Title cannot exceed 150 characters.")]
        public string Title { get; set; } = string.Empty;

        [Display(Name = "Course")]
        public int? CourseId { get; set; }

        [Display(Name = "Study Notes")]
        public string? Notes { get; set; }

        [Display(Name = "Transcript")]
        public string? TranscriptText { get; set; }

        [Display(Name = "Pin to top")]
        public bool IsPinned { get; set; }
    }
}