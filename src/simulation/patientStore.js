/**
 * Local-only Patient Cohort Folders store (persisted via localStorage).
 * Keeps saved simulations, scenario A/B comparisons, snapshots, and custom protocols organized per patient.
 */
const STORAGE_KEY = 'kinesim_patients_v5';

export function createPatientFolder(name, diagnosis = 'General Rehab', notes = '') {
  return {
    id: `pat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: String(name || 'Patient').trim().slice(0, 48) || 'Patient',
    diagnosis: String(diagnosis || 'General Rehab').trim().slice(0, 64),
    notes: String(notes || ''),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    snapshots: [],
    compare: { a: null, b: null, notes: '' },
    angleChecks: []
  };
}

export function loadPatientStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.folders) && parsed.folders.length > 0) {
        return {
          activeId: parsed.activeId || parsed.folders[0].id,
          folders: parsed.folders
        };
      }
    }
  } catch {
    // Fallback to initial cohort below
  }
  const initial = createPatientFolder('Default Clinic Cohort', 'Baseline Screening', 'Local-only workspace folder.');
  return { activeId: initial.id, folders: [initial] };
}

export function savePatientStore(store) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveFolder(store) {
  return store.folders.find((f) => f.id === store.activeId) || store.folders[0];
}
