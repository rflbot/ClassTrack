using ClassTrack.Data;
using ClassTrack.Models;
using Microsoft.EntityFrameworkCore;

namespace ClassTrack.Repositories
{
    public class VideoNoteRepository : IVideoNoteRepository
    {
        private readonly ApplicationDbContext _context;

        public VideoNoteRepository(ApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<List<VideoNote>> GetAllByUserAsync(string userId, string? searchTerm = null, int? courseId = null)
        {
            var query = _context.VideoNotes
                .Include(v => v.Course)
                .Where(v => v.UserId == userId);

            if (courseId.HasValue)
            {
                query = query.Where(v => v.CourseId == courseId.Value);
            }

            if (!string.IsNullOrWhiteSpace(searchTerm))
            {
                var term = searchTerm.Trim().ToLower();
                query = query.Where(v =>
                    v.Title.ToLower().Contains(term) ||
                    (v.Notes != null && v.Notes.ToLower().Contains(term)) ||
                    (v.TranscriptText != null && v.TranscriptText.ToLower().Contains(term)) ||
                    (v.Course != null && (
                        v.Course.Code.ToLower().Contains(term) ||
                        v.Course.Title.ToLower().Contains(term)
                    )));
            }

            return await query
                .OrderByDescending(v => v.IsPinned)
                .ThenByDescending(v => v.CreatedAt)
                .ToListAsync();
        }

        public async Task<VideoNote?> GetByIdAsync(int id, string userId)
        {
            return await _context.VideoNotes
                .Include(v => v.Course)
                .FirstOrDefaultAsync(v => v.Id == id && v.UserId == userId);
        }

        public async Task<int> GetCountByUserAsync(string userId)
        {
            return await _context.VideoNotes.CountAsync(v => v.UserId == userId);
        }

        public async Task AddAsync(VideoNote videoNote)
        {
            _context.VideoNotes.Add(videoNote);
            await _context.SaveChangesAsync();
        }

        public async Task UpdateAsync(VideoNote videoNote)
        {
            _context.VideoNotes.Update(videoNote);
            await _context.SaveChangesAsync();
        }

        public async Task DeleteAsync(VideoNote videoNote)
        {
            _context.VideoNotes.Remove(videoNote);
            await _context.SaveChangesAsync();
        }
    }
}