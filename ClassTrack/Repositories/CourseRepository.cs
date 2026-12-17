using ClassTrack.Data;
using ClassTrack.Models;
using Microsoft.EntityFrameworkCore;

namespace ClassTrack.Repositories
{
    public class CourseRepository : ICourseRepository
    {
        private readonly ApplicationDbContext _context;

        public CourseRepository(ApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<List<Course>> GetAllByUserAsync(string userId, string? searchTerm = null)
        {
            var query = _context.Courses
                .Include(c => c.Lectures)
                .Include(c => c.VideoNotes)
                .Where(c => c.UserId == userId);

            if (!string.IsNullOrWhiteSpace(searchTerm))
            {
                var term = searchTerm.Trim().ToLower();
                query = query.Where(c =>
                    c.Code.ToLower().Contains(term) ||
                    c.Title.ToLower().Contains(term));
            }

            return await query
                .OrderBy(c => c.Code)
                .ToListAsync();
        }

        public async Task<Course?> GetByIdAsync(int id, string userId)
        {
            return await _context.Courses
                .Include(c => c.Lectures)
                .Include(c => c.VideoNotes)
                .FirstOrDefaultAsync(c => c.Id == id && c.UserId == userId);
        }

        public async Task<bool> CodeExistsAsync(string code, string userId, int? excludeCourseId = null)
        {
            var normalized = code.Trim().ToUpper();
            return await _context.Courses.AnyAsync(c =>
                c.UserId == userId &&
                c.Code.ToUpper() == normalized &&
                (!excludeCourseId.HasValue || c.Id != excludeCourseId.Value));
        }

        public async Task AddAsync(Course course)
        {
            _context.Courses.Add(course);
            await _context.SaveChangesAsync();
        }

        public async Task UpdateAsync(Course course)
        {
            _context.Courses.Update(course);
            await _context.SaveChangesAsync();
        }

        public async Task DeleteAsync(Course course)
        {
            // Safely detach lectures and videos before deleting so SQL Server FK constraints never throw
            var linkedLectures = await _context.Lectures
                .Where(l => l.CourseId == course.Id)
                .ToListAsync();
            foreach (var lecture in linkedLectures)
                lecture.CourseId = null;

            var linkedVideos = await _context.VideoNotes
                .Where(v => v.CourseId == course.Id)
                .ToListAsync();
            foreach (var video in linkedVideos)
                video.CourseId = null;

            _context.Courses.Remove(course);
            await _context.SaveChangesAsync();
        }
    }
}