import { describe, expect, it } from 'vite-plus/test';
import type { PlanDayData, WorkoutLogData } from './training';
import {
    clearWorkoutDraft,
    completedWorkoutSets,
    newWorkoutSession,
    readWorkoutDraft,
    saveWorkoutDraft,
    workoutDraftContext,
} from './workout-session';

function workoutDay(): PlanDayData {
    return {
        id: 11,
        title: 'Day A',
        notes: null,
        exercises: [
            {
                id: 22,
                exercise: {
                    id: 33,
                    name: 'Squat',
                    name_en: 'Squat',
                    muscle_group: 'legs',
                    equipment: 'barbell',
                    video_url: null,
                    instructions: null,
                    custom: false,
                },
                sets: 3,
                reps: '5',
                rest_seconds: 90,
                target_weight_kg: 60,
                notes: null,
            },
        ],
    };
}

function previousWorkout(): WorkoutLogData {
    return {
        id: 1,
        plan_day_id: 11,
        title: 'Day A',
        performed_on: '2026-12-14',
        duration_minutes: 30,
        effort: 6,
        notes: null,
        sets: [1, 2, 3].map((set_number) => ({
            exercise_id: 33,
            exercise_name: 'Squat',
            set_number,
            reps: 5,
            weight_kg: 60,
            completed: true,
        })),
    };
}

function memoryStorage() {
    const records = new Map<string, string>();
    return {
        getItem: (key: string) => records.get(key) ?? null,
        setItem: (key: string, value: string) => {
            records.set(key, value);
        },
        removeItem: (key: string) => {
            records.delete(key);
        },
    };
}

describe('workout completion', () => {
    it('does not submit unchecked repetitions prefilled from a previous workout', () => {
        const day = workoutDay();
        const session = newWorkoutSession(day, previousWorkout());
        expect(session.sets[0].map((set) => set.reps)).toEqual(['5', '5', '5']);
        expect(completedWorkoutSets(day, session.sets)).toEqual([]);
        session.sets[0][1].completed = true;
        expect(completedWorkoutSets(day, session.sets)).toEqual([
            {
                exercise_id: 33,
                set_number: 2,
                reps: 5,
                weight_kg: 60,
                completed: true,
            },
        ]);
    });

    it('typing reps or weight alone does not complete a set', () => {
        const day = workoutDay();
        const session = newWorkoutSession(day);
        session.sets[0][0] = { reps: '12', weight: '70', completed: false };
        expect(completedWorkoutSets(day, session.sets)).toEqual([]);
        session.sets[0][0].completed = true;
        expect(completedWorkoutSets(day, session.sets)).toHaveLength(1);
        session.sets[0][0].completed = false;
        expect(completedWorkoutSets(day, session.sets)).toEqual([]);
    });

    it('prefills the original set number after earlier sets were skipped', () => {
        const day = workoutDay();
        const last = previousWorkout();
        last.sets = [last.sets[1]];
        const session = newWorkoutSession(day, last);
        expect(session.sets[0].map((set) => set.reps)).toEqual(['', '5', '']);
        expect(completedWorkoutSets(day, session.sets)).toEqual([]);
    });
});

describe('workout draft recovery', () => {
    it('restores all fields and extra sets after reload with no shared memory', () => {
        const day = workoutDay();
        const storage = memoryStorage();
        const context = workoutDraftContext('trainee@example.test', 7, day);
        const session = newWorkoutSession(day, previousWorkout());
        session.sets[0][1] = { reps: '8', weight: '65.5', completed: true };
        session.sets[0].push({ reps: '6', weight: '70', completed: false });
        session.effort = 9;
        session.duration = '45';
        session.notes = 'Finish remaining sets later';
        session.performedOn = '2026-12-14';
        expect(saveWorkoutDraft(context, session, () => storage)).toBe(true);
        const restored = readWorkoutDraft(
            workoutDraftContext('trainee@example.test', 7, workoutDay()),
            () => storage,
        );
        expect(restored).toEqual(session);
        expect(restored).not.toBe(session);
        expect(completedWorkoutSets(day, restored!.sets)).toHaveLength(1);
    });

    it('keeps drafts separate for each account, plan and workout day', () => {
        const day = workoutDay();
        const storage = memoryStorage();
        const context = workoutDraftContext('one@example.test', 7, day);
        saveWorkoutDraft(context, newWorkoutSession(day), () => storage);
        for (const other of [
            workoutDraftContext('two@example.test', 7, day),
            workoutDraftContext('one@example.test', 8, day),
            workoutDraftContext('one@example.test', 7, { ...day, id: 12 }),
        ])
            expect(readWorkoutDraft(other, () => storage)).toBeNull();
        expect(readWorkoutDraft(context, () => storage)).not.toBeNull();
    });

    it('does not restore a draft against changed exercises or set counts', () => {
        const day = workoutDay();
        const storage = memoryStorage();
        const context = workoutDraftContext('one@example.test', 7, day);
        saveWorkoutDraft(context, newWorkoutSession(day), () => storage);
        const changed = workoutDay();
        changed.exercises[0].exercise.id = 99;
        expect(
            readWorkoutDraft(
                workoutDraftContext('one@example.test', 7, changed),
                () => storage,
            ),
        ).toBeNull();
        changed.exercises[0].exercise.id = 33;
        changed.exercises[0].sets = 4;
        expect(
            readWorkoutDraft(
                workoutDraftContext('one@example.test', 7, changed),
                () => storage,
            ),
        ).toBeNull();
    });

    it('clears only the current draft when a workout is saved or discarded', () => {
        const day = workoutDay();
        const storage = memoryStorage();
        const one = workoutDraftContext('one@example.test', 7, day);
        const two = workoutDraftContext('two@example.test', 7, day);
        saveWorkoutDraft(one, newWorkoutSession(day), () => storage);
        saveWorkoutDraft(two, newWorkoutSession(day), () => storage);
        clearWorkoutDraft(one, () => storage);
        expect(readWorkoutDraft(one, () => storage)).toBeNull();
        expect(readWorkoutDraft(two, () => storage)).not.toBeNull();
    });

    it('ignores malformed JSON and structurally invalid stored drafts', () => {
        const day = workoutDay();
        const context = workoutDraftContext('one@example.test', 7, day);
        const storage = memoryStorage();
        for (const value of [
            '{broken',
            'null',
            '[]',
            '{}',
            JSON.stringify({
                signature: context.signature,
                draft: { ...newWorkoutSession(day), sets: null },
            }),
        ]) {
            storage.setItem(context.key, value);
            expect(readWorkoutDraft(context, () => storage)).toBeNull();
        }
    });

    it('handles restricted storage without crashing the workout or successful save', () => {
        const day = workoutDay();
        const context = workoutDraftContext('one@example.test', 7, day);
        const denied = () => {
            throw new Error('Storage denied');
        };
        expect(readWorkoutDraft(context, denied)).toBeNull();
        expect(saveWorkoutDraft(context, newWorkoutSession(day), denied)).toBe(
            false,
        );
        expect(() => clearWorkoutDraft(context, denied)).not.toThrow();
        const full = {
            ...memoryStorage(),
            setItem: () => {
                throw new Error('Quota exceeded');
            },
        };
        expect(
            saveWorkoutDraft(context, newWorkoutSession(day), () => full),
        ).toBe(false);
    });

    it('never shares a draft without an authenticated owner', () => {
        const day = workoutDay();
        const storage = memoryStorage();
        const context = workoutDraftContext(null, 7, day);
        expect(
            saveWorkoutDraft(context, newWorkoutSession(day), () => storage),
        ).toBe(false);
        expect(readWorkoutDraft(context, () => storage)).toBeNull();
    });
});
