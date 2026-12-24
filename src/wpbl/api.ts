// Every WPBL read, re-exported from the modules under api/, one per table family. Kept as the one
// import path so the section's importers and the tests that mock '../api' do not have to know
// which module holds a read. core.ts (the timeout, the dedupe, the caches' clocks, paging) is
// internal: only the dev read overlay's slot leaves it, and a name only the modules share with each
// other stays off this list.
export {
  type WpblReadOverlay, installWpblReadOverlay
} from './api/core'
export {
  getCachedWpblTeams, fetchWpblTeams, getCachedWpblSchedule, mergeSchedule, fetchWpblSchedule,
  LIVE_POLL_MS, fetchWpblGameLive, getCachedWpblSiteGames, fetchWpblSiteGames,
  fetchWpblGameDetails, fetchWpblAllGameDetails, getCachedWpblAllGameDetails, fetchWpblGameRevisions, countsInStandings, computeStandings
} from './api/games'
export {
  getCachedWpblAllPlayers, fetchWpblRoster, fetchWpblLineupHistory, fetchWpblPitchingUsage,
  fetchWpblPlayerLines, getCachedWpblRoster, getCachedWpblLineupHistory,
  getCachedWpblPitchingUsage, getSeedWpblPlayerLines, wpblStatsCacheAgeMs,
  wpblHomeCacheAgeMs, fetchWpblAllPlayers, getCachedWpblPlayerSeasons, fetchWpblPlayerSeasons
} from './api/players'
export {
  type WpblLinesResult, getCachedWpblAllLines, mergeBulkLines, getCachedWpblAllFielding,
  fetchWpblAllFielding, fetchWpblAllLines, type WpblScoreCardLines, fetchWpblScoreCardLines,
  fetchWpblGameLines, fetchWpblLinesForGames, fetchWpblLiveLines
} from './api/lines'
export {
  getCachedWpblTrackingBoard, getCachedWpblTrackedGameIds, fetchWpblPitcherLocations, fetchWpblTrackedSeasons, getCachedWpblTrackedSeasons, type WpblTrackedSeasonsRead,
  getCachedWpblPitcherLocations, fetchWpblTrackedGameCount, fetchWpblTrackingBoard,
  fetchWpblTrackedGameIds, fetchWpblGameTracking, fetchWpblGameBalls, fetchWpblGameFielding, fetchWpblGameBetween, fetchWpblGameScorerNotes, fetchWpblPitchPlaces, type WpblPitchLoc,
  fetchWpblBatterContact, getCachedWpblBatterContact, fetchWpblTrackingPitchTypes, getCachedWpblTrackingPitchTypes,
  type WpblContactBall, fetchWpblCalledPitches, getCachedWpblCalledPitches, type WpblCalledPitch,
  fetchWpblExplorerPitches, getCachedWpblExplorerPitches, fetchWpblGamesPitches, getCachedWpblGamesPitches,
  type WpblExplorerPitchRow, type WpblExplorerRole,
  fetchWpblPricedBalls,
  fetchWpblTrackedBoard, getCachedWpblTrackedBoard, type WpblTrackedBoardRead,
  fetchWpblFieldedBalls, fetchWpblCatcherThrows,
} from './api/tracking'
export {
  getCachedWpblRunEnvironment, fetchWpblRunEnvironment, fetchWpblPlayLog, getCachedWpblPlayLog, isBattedBall,
  fetchWpblAllRunValuePlays, getCachedWpblAllRunValuePlays, fetchWpblAllPitchPlays,
  getCachedWpblAllPitchPlays, fetchWpblBattedBalls, fetchWpblAllMatchupPlays,
  getCachedWpblAllMatchupPlays, getCachedWpblPlayerMatchupPlays, fetchWpblPlayerMatchupPlays,
  applyPlayCorrections, fetchWpblGamePlays, fetchWpblGameRecapPlays
} from './api/plays'
export {
  getCachedWpblVideos, getCachedWpblVideoTags, getCachedWpblRecaps, getCachedWpblArticles,
  fetchWpblRecaps, fetchWpblVideos, fetchWpblVideoRow, fetchWpblVideoTags, fetchWpblArticles, saveWpblVideoTag,
  deleteWpblVideoTag, fetchWpblGameMarks, fetchWpblGameReplay
} from './api/media'
export {
  getCachedWpblPhotos, fetchWpblPhotos, FAN_PHOTOS_CHANGED_EVENT, invalidateWpblFanPhotos,
  getCachedWpblFanPhotoIndex, fetchWpblFanPhotoIndex, type WpblFanPhotoRow, fetchWpblFanPhotoQueue,
  setFanPhotoApproved, updateFanPhoto, addFanPhotoSubject, removeFanPhotoSubject,
  upsertFanPhotoCategory, upsertFanPhotoFigure, findFanPhotoBySha, insertFanPhoto,
  fetchFanPhotoContributors, createFanPhotoContributor, updateFanPhotoContributor,
  fetchR2StorageSnapshots, type R2StorageSnapshot
} from './api/photos'
export {
  fetchPhotosToTag, suggestPhotoTags, reportPhoto,
  fetchPhotoTagReview, setOpenForTagging, decideSuggestions, discardSuggester, blockSuggester,
  unblockSuggester, resolvePhotoReports,
  type PhotoToTag, type TagSubject, type TagAnswer, type ReportReason,
  type PhotoTagSuggestion, type PhotoReport, type PhotoTagReview,
} from './api/photoTagging'
export {
  fetchPendingPhotoSubmissions, fetchSubmissionRender, approvePhotoSubmission, rejectPhotoSubmission,
  blockPhotoUploader, daysLeft, type PhotoSubmission, type SubmissionSubject,
  fetchUploadTerms, submitPhoto, fetchMySubmissions, removeMySubmission,
  type UploadTerms, type SubmitAnswer, type MySubmission,
} from './api/photoSubmissions'
export {
  getCachedWpblRosterMoves, getStoredWpblRosterMoves, fetchWpblRosterMoves, ROSTER_MOVES_CHANGED_EVENT,
  refreshWpblRosterMoves, saveWpblRosterMove, saveWpblTrade, deleteWpblRosterMove, type NewRosterMove
} from './api/offseasonMoves'
export { fetchDraftLive, saveDraftLive } from './api/draftNight'
export { fetchDraftAlert, sendDraftAlert, type DraftAlert } from './api/draftAlert'
export {
  type WpblNotePost, fetchWpblNotePosts, saveWpblNotePost, deleteWpblNotePost
} from './api/notePosts'
