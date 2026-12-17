using ClassTrack.Models;

namespace ClassTrack.ViewModels
{
    public class DashboardViewModel
    {
        public string FullName { get; set; } = string.Empty;
        public int TotalCourses { get; set; }
        public int TotalLectures { get; set; }
        public int TotalVideos { get; set; }
        public int TotalSnapshots { get; set; }

        // Polymorphic collection combining Lectures and VideoNotes via StudyRecord base class
        public List<StudyRecord> RecentActivity { get; set; } = new();
        public List<Course> Courses { get; set; } = new();
    }
}