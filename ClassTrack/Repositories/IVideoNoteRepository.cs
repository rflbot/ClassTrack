using ClassTrack.Models;

namespace ClassTrack.Repositories
{
    public interface IVideoNoteRepository
    {
        Task<List<VideoNote>> GetAllByUserAsync(string userId, string? searchTerm = null, int? courseId = null);
        Task<VideoNote?> GetByIdAsync(int id, string userId);
        Task<int> GetCountByUserAsync(string userId);
        Task AddAsync(VideoNote videoNote);
        Task UpdateAsync(VideoNote videoNote);
        Task DeleteAsync(VideoNote videoNote);
    }
}