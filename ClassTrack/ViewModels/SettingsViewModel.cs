using System.ComponentModel.DataAnnotations;

namespace ClassTrack.ViewModels
{
    public class SettingsViewModel
    {
        [Required(ErrorMessage = "Full name is required.")]
        [StringLength(100)]
        [Display(Name = "Full Name")]
        public string FullName { get; set; } = string.Empty;

        [Required]
        [Display(Name = "Theme Mode")]
        public string ThemePreference { get; set; } = "dark";

        [Required]
        [RegularExpression("^#([A-Fa-f0-9]{6})$", ErrorMessage = "Choose a valid hex color (e.g., #4F46E5).")]
        [Display(Name = "Accent Color")]
        public string AccentColor { get; set; } = "#4F46E5";

        [Range(0.5, 2.0, ErrorMessage = "Playback speed must be between 0.5x and 2.0x.")]
        [Display(Name = "Default Playback Speed")]
        public double DefaultPlaybackSpeed { get; set; } = 1.0;

        [Display(Name = "Auto-run OCR on new board snapshots")]
        public bool AutoRunOcr { get; set; }
    }
}