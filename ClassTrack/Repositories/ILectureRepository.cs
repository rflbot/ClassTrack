using ClassTrack.Models;

namespace ClassTrack.Repositories
{
    public interface ILectureRepository
    {
        Task<List<Lecture>> GetAllByUserAsync(string userId, string? searchTerm = null, int? courseId = null);
        Task<Lecture?> GetByIdAsync(int id, string userId, bool includeSnapshots = true);
        Task AddAsync(Lecture lecture);
        Task UpdateAsync(Lecture lecture);
        Task DeleteAsync(Lecture lecture);

        Task<BoardSnapshot?> GetSnapshotByIdAsync(int snapshotId, string userId);
        Task AddSnapshotAsync(BoardSnapshot snapshot);
        Task UpdateSnapshotAsync(BoardSnapshot snapshot);
        Task DeleteSnapshotAsync(BoardSnapshot snapshot);
    }
}