using System.Data;
using ClassTrack.Web.Models;
using Dapper;
using Microsoft.Data.SqlClient;

namespace ClassTrack.Web.Data
{
    public class ClassTrackRepository
    {
        private readonly string _connectionString;

        public ClassTrackRepository(IConfiguration configuration)
        {
            _connectionString = configuration.GetConnectionString("DefaultConnection")
                ?? throw new InvalidOperationException("Connection string 'DefaultConnection' not found.");
        }

        private SqlConnection CreateConnection() => new SqlConnection(_connectionString);

        public async Task<List<LectureSession>> GetAllSessionsAsync()
        {
            using var conn = CreateConnection();
            const string sql = @"
                SELECT 
                    s.session_id AS SessionId,
                    s.course_code AS CourseCode,
                    s.title AS Title,
                    s.start_time AS StartTime,
                    s.duration_seconds AS DurationSeconds,
                    s.audio_file_path AS AudioFilePath,
                    (SELECT COUNT(*) FROM dbo.SESSION_MARKERS m WHERE m.session_id = s.session_id) AS MarkerCount
                FROM dbo.LECTURE_SESSIONS s
                ORDER BY s.start_time DESC;";

            var rows = await conn.QueryAsync<LectureSession>(sql);
            return rows.ToList();
        }

        public async Task<SessionBundle?> GetSessionBundleAsync(string sessionId)
        {
            using var conn = CreateConnection();
            const string sql = @"
                SELECT session_id AS SessionId, course_code AS CourseCode, title AS Title,
                       start_time AS StartTime, duration_seconds AS DurationSeconds, audio_file_path AS AudioFilePath
                FROM dbo.LECTURE_SESSIONS WHERE session_id = @SessionId;

                SELECT marker_id AS MarkerId, session_id AS SessionId, timestamp_offset AS TimestampOffset,
                       image_path AS ImagePath, ocr_extracted_text AS OcrExtractedText
                FROM dbo.SESSION_MARKERS WHERE session_id = @SessionId
                ORDER BY timestamp_offset ASC;

                SELECT segment_id AS SegmentId, session_id AS SessionId, start_offset AS StartOffset,
                       end_offset AS EndOffset, segment_text AS SegmentText
                FROM dbo.TRANSCRIPT_SEGMENTS WHERE session_id = @SessionId
                ORDER BY start_offset ASC;";

            using var multi = await conn.QueryMultipleAsync(sql, new { SessionId = sessionId });
            var session = await multi.ReadFirstOrDefaultAsync<LectureSession>();
            if (session == null) return null;

            return new SessionBundle
            {
                Session = session,
                Markers = (await multi.ReadAsync<SessionMarker>()).ToList(),
                Transcripts = (await multi.ReadAsync<TranscriptSegment>()).ToList()
            };
        }

        public async Task SaveSessionWithMarkersAsync(
            LectureSession session,
            List<SessionMarker> markers,
            List<TranscriptSegment> transcripts)
        {
            using var conn = CreateConnection();
            await conn.OpenAsync();
            using var tx = conn.BeginTransaction();

            try
            {
                await conn.ExecuteAsync("dbo.sp_CreateLectureSession", new
                {
                    session_id = session.SessionId,
                    course_code = session.CourseCode,
                    title = session.Title,
                    start_time = session.StartTime,
                    duration_seconds = session.DurationSeconds,
                    audio_file_path = session.AudioFilePath
                }, tx, commandType: CommandType.StoredProcedure);

                foreach (var m in markers)
                {
                    await conn.ExecuteAsync("dbo.sp_InsertSessionMarker", new
                    {
                        marker_id = m.MarkerId,
                        session_id = session.SessionId,
                        timestamp_offset = m.TimestampOffset,
                        image_path = m.ImagePath,
                        ocr_extracted_text = m.OcrExtractedText
                    }, tx, commandType: CommandType.StoredProcedure);
                }

                foreach (var t in transcripts)
                {
                    await conn.ExecuteAsync("dbo.sp_InsertTranscriptSegment", new
                    {
                        segment_id = t.SegmentId,
                        session_id = session.SessionId,
                        start_offset = t.StartOffset,
                        end_offset = t.EndOffset,
                        segment_text = t.SegmentText
                    }, tx, commandType: CommandType.StoredProcedure);
                }

                tx.Commit();
            }
            catch
            {
                tx.Rollback();
                throw;
            }
        }

        public async Task UpdateMarkerOcrAsync(string markerId, string ocrText)
        {
            using var conn = CreateConnection();
            await conn.ExecuteAsync("dbo.sp_UpdateMarkerOcrText", new
            {
                marker_id = markerId,
                ocr_extracted_text = ocrText
            }, commandType: CommandType.StoredProcedure);
        }

        public async Task<List<MultimodalSearchResult>> SearchMultimodalAsync(string sessionId, string query)
        {
            using var conn = CreateConnection();
            var results = await conn.QueryAsync<MultimodalSearchResult>(
                "dbo.sp_SearchLectureMultimodal",
                new { session_id = sessionId, search_query = query },
                commandType: CommandType.StoredProcedure);

            return results.ToList();
        }
        public async Task<bool> DeleteSessionAsync(string sessionId)
        {
            using var conn = CreateConnection();
            const string sql = "DELETE FROM dbo.LECTURE_SESSIONS WHERE session_id = @SessionId;";
            var affected = await conn.ExecuteAsync(sql, new { SessionId = sessionId });
            return affected > 0;
        }
    }
}