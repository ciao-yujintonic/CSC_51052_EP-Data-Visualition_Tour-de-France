// Shared state for linked views. The URL decides the page; this holds what the
// views and the persistent map need to stay in sync.
//   selectedStageId  the stage page's stage (null on the overview)
//   hoveredStageId   the stage under the pointer, in any view
//   stageType        overview filter
//   selectedRiderId  the rider drawer (mirrors ?rider= in the URL)
export const state = { year: 2025, selectedStageId: null, hoveredStageId: null, stageType: 'All', selectedRiderId: null };
