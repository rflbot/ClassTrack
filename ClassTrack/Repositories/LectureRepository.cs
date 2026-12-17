using ClassTrack.Data;
using ClassTrack.Models;
using Microsoft.EntityFrameworkCore;

namespace ClassTrack.Repositories
{
    public class LectureRepository : ILectureRepository
    {
        private readonly ApplicationDbContext _context;

        public LectureRepository(ApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<List<Lecture>> GetAllByUserAsync(string userId, string? searchTerm = null, int? courseId = null)
        {
            var query = _context.Lectures
                .Include(l => l.Course)
                .Include(l => l.Snapshots)
                .Where(l => l.UserId == userId);

            if (courseId.HasValue)
            {
                query = query.Where(l => l.CourseId == courseId.Value);
            }

            if (!string.IsNullOrWhiteSpace(searchTerm))
            {
                var term = searchTerm.Trim().ToLower();
                query = query.Where(l =>
                    l.Title.ToLower().Contains(term) ||
                    (l.Notes != null && l.Notes.ToLower().Contains(term)) ||
                    (l.TranscriptText != null && l.TranscriptText.ToLower().Contains(term)) ||
                    (l.Course != null && (l.Course.Code.ToLower().Contains(term) || l.Course.Title.ToLower().Contains(term))) ||
                    l.Snapshots.Any(s =>
                        (s.OcrText != null && s.OcrText.ToLower().Contains(term)) ||
                        (s.Caption != null && s.Caption.ToLower().Contains(term))));
            }

            return await query
                .OrderByDescending(l => l.IsPinned)
                .ThenByDescending(l => l.CreatedAt)
                .ToListAsync();
        }

        public async Task<Lecture?> GetByIdAsync(int id, string userId, bool includeSnapshots = true)
        {
            IQueryable<Lecture> query = _context.Lectures.Include(l => l.Course);

            if (includeSnapshots)
            {
                query = query.Include(l => l.Snapshots.OrderBy(s => s.TimestampSeconds));
            }

            return await query.FirstOrDefaultAsync(l => l.Id == id && l.UserId == userId);
        }

        public async Task AddAsync(Lecture lecture)
        {
            _context.Lectures.Add(lecture);
            await _context.SaveChangesAsync();
        }

        public async Task UpdateAsync(Lecture lecture)
        {
            _context.Lectures.Update(lecture);
            await _context.SaveChangesAsync();
        }

        public async Task DeleteAsync(Lecture lecture)
        {
            _context.Lectures.Remove(lecture);
            await _context.SaveChangesAsync();
        }

        public async Task<BoardSnapshot?> GetSnapshotByIdAsync(int snapshotId, string userId)
        {
            return await _context.BoardSnapshots
                .Include(s => s.Lecture)
                .FirstOrDefaultAsync(s => s.Id == snapshotId && s.Lecture != null && s.Lecture.UserId == userId);
        }

        public async Task AddSnapshotAsync(BoardSnapshot snapshot)
        {
            _context.BoardSnapshots.Add(snapshot);
            await _context.SaveChangesAsync();
        }

        public async Task UpdateSnapshotAsync(BoardSnapshot snapshot)
        {
            _context.BoardSnapshots.Update(snapshot);
            await _context.SaveChangesAsync();
        }

        public async Task DeleteSnapshotAsync(BoardSnapshot snapshot)
        {
            _context.BoardSnapshots.Remove(snapshot);
            await _context.SaveChangesAsync();
        }
    }
}