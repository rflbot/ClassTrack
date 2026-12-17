using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc.Rendering;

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

        [Display(Name = "Video Notes")]
        public string? Notes { get; set; }

        [Display(Name = "Pin to top of Video Vault")]
        public bool IsPinned { get; set; }

        public List<SelectListItem> Courses { get; set; } = new();
    }
}