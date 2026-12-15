import type { PlanDayData, WorkoutLogData } from './training';

export type SetDraft = { reps: string; weight: string; completed: boolean };
export type WorkoutSessionDraft = {
    sets: SetDraft[][];
    effort: number;
    duration: string;
    notes: string;
    performedOn: string;
};

type DraftContext = {
    key: string;
    signature: string;
    setCounts: number[];
};
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type StorageProvider = () => DraftStorage;

export function workoutDraftContext(
    owner: string | null,
    planId: number,
    day: PlanDayData,
): DraftContext {
    return {
        key: owner
            ? `fitnessos-workout-draft:v1:${encodeURIComponent(owner)}:${planId}:${day.id}`
            : '',
        signature: JSON.stringify(
            day.exercises.map((item) => [
                item.id,
                item.exercise.id,
                item.sets,
                item.reps,
                item.target_weight_kg,
            ]),
        ),
        setCounts: day.exercises.map((item) => item.sets),
    };
}

export function newWorkoutSession(
    day: PlanDayData,
    lastLog?: WorkoutLogData,
): WorkoutSessionDraft {
    return {
        sets: day.exercises.map((item) => {
            const previous = (lastLog?.sets ?? []).filter(
                (set) => set.exercise_id === item.exercise.id && set.completed,
            );
            return Array.from({ length: item.sets }, (_, index) => ({
                reps:
                    previous
                        .find((set) => set.set_number === index + 1)
                        ?.reps?.toString() ?? '',
                weight:
                    previous
                        .find((set) => set.set_number === index + 1)
                        ?.weight_kg?.toString() ??
                    item.target_weight_kg?.toString() ??
                    '',
                completed: false,
            }));
        }),
        effort: 7,
        duration: '',
        notes: '',
        performedOn: new Date().toLocaleDateString('en-CA'),
    };
}

/** Only explicit completion makes a set part of a submitted workout. */
export function completedWorkoutSets(day: PlanDayData, sets: SetDraft[][]) {
    return day.exercises.flatMap((item, exerciseIndex) =>
        sets[exerciseIndex]
            .map((set, setIndex) => ({
                exercise_id: item.exercise.id,
                set_number: setIndex + 1,
                reps: set.reps === '' ? null : Number(set.reps),
                weight_kg: set.weight === '' ? null : Number(set.weight),
                completed: set.completed,
            }))
            .filter((set) => set.completed),
    );
}

function isSession(
    value: unknown,
    context: DraftContext,
): value is WorkoutSessionDraft {
    if (typeof value !== 'object' || value === null) return false;
    const draft = value as Record<string, unknown>;
    return (
        typeof draft.effort === 'number' &&
        Number.isInteger(draft.effort) &&
        draft.effort >= 1 &&
        draft.effort <= 10 &&
        typeof draft.duration === 'string' &&
        typeof draft.notes === 'string' &&
        typeof draft.performedOn === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(draft.performedOn) &&
        Array.isArray(draft.sets) &&
        draft.sets.length === context.setCounts.length &&
        draft.sets.every(
            (list: unknown, index: number) =>
                Array.isArray(list) &&
                list.length >= context.setCounts[index] &&
                list.length <= 20 &&
                list.every((set: unknown) => {
                    if (typeof set !== 'object' || set === null) return false;
                    const item = set as Record<string, unknown>;
                    return (
                        typeof item.reps === 'string' &&
                        typeof item.weight === 'string' &&
                        typeof item.completed === 'boolean'
                    );
                }),
        )
    );
}

export function readWorkoutDraft(
    context: DraftContext,
    storage: StorageProvider = () => localStorage,
): WorkoutSessionDraft | null {
    if (!context.key) return null;
    try {
        const saved: unknown = JSON.parse(
            storage().getItem(context.key) ?? 'null',
        );
        if (typeof saved !== 'object' || saved === null) return null;
        const payload = saved as Record<string, unknown>;
        return payload.signature === context.signature &&
            isSession(payload.draft, context)
            ? payload.draft
            : null;
    } catch {
        return null;
    }
}

export function saveWorkoutDraft(
    context: DraftContext,
    draft: WorkoutSessionDraft,
    storage: StorageProvider = () => localStorage,
): boolean {
    if (!context.key) return false;
    try {
        storage().setItem(
            context.key,
            JSON.stringify({ signature: context.signature, draft }),
        );
        return true;
    } catch {
        return false;
    }
}

export function clearWorkoutDraft(
    context: DraftContext,
    storage: StorageProvider = () => localStorage,
): void {
    if (!context.key) return;
    try {
        storage().removeItem(context.key);
    } catch {
        // Restricted storage must not turn a saved workout into a failed request.
    }
}
