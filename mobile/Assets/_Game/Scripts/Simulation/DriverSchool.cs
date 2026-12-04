// Driver School — C# port of web/src/game/simulation/driverSchool.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Short guided lessons on the Delhi route. Each lesson sets the train up,
// then walks through steps; a step is done when its check is true for a
// moment (HOLD seconds).

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    public class LessonSetup
    {
        public float s;
        public float kmh;
        public bool released;
        public bool signalsLesson;
    }

    public class LessonStep
    {
        public string text;
        public Func<LessonContext, bool> check;
    }

    public class Lesson
    {
        public string id;
        public string title;
        public string summary;
        public LessonSetup setup;
        public LessonStep[] steps;
    }

    public struct LessonContext
    {
        public TrainState train;
        public Journey journey;
        public NextSignalResult? signal;
        public int passed;
    }

    public class LessonState
    {
        public string id;
        public int step;
        public float held;
        public bool done;
        public int passed;
    }

    public static class DriverSchool
    {
        private const float Hold = 0.6f;

        public static readonly Lesson[] Lessons = new Lesson[]
        {
            new()
            {
                id = "brakes",
                title = "1 · The air brake",
                summary = "Release and apply the A9 automatic brake, and read the brake pipe and cylinder gauges.",
                setup = new LessonSetup { s = 410f, kmh = 0f },
                steps = new LessonStep[]
                {
                    new() { text = "You are at New Delhi with the A9 brake fully applied (BP 3.4). Hold X to release it and watch the brake pipe (BP) gauge climb.",
                            check = ctx => ctx.train.brakeHandle < 0.04f },
                    new() { text = "Keep it released until BP reaches 5.0 kg/cm\u00b2. Below 4.75 the loco cuts traction \u2014 a real interlock, not a bug.",
                            check = ctx => ctx.train.bp > 4.95f },
                    new() { text = "Now apply a little brake: tap Space until the handle reads \"Min. reduction\" or \"Service\" and watch BC (brake cylinder) rise.",
                            check = ctx => ctx.train.brakeHandle >= 0.04f && ctx.train.bc > 0.4f && ctx.train.bp < 4.9f },
                    new() { text = "The brakes take time to build and to release \u2014 that delay is why trains need distance. Release again with X until BC falls below 0.2.",
                            check = ctx => ctx.train.bc < 0.2f && ctx.train.brakeHandle < 0.04f },
                }
            },
            new()
            {
                id = "power",
                title = "2 · Power and regenerative braking",
                summary = "Notch up the TE/BE lever, respect the yard limit, coast, and slow down with the motors.",
                setup = new LessonSetup { s = 410f, kmh = 0f, released = true },
                steps = new LessonStep[]
                {
                    new() { text = "Hold W to notch the TE/BE lever up to about 30 %. The train starts to roll \u2014 traction builds over a second or two.",
                            check = ctx => ctx.train.lever >= 0.28f && ctx.train.speedMps > 0.5f },
                    new() { text = "Accelerate to 25 km/h. The yard limit is 30 km/h until the whole train has cleared the turnouts.",
                            check = ctx => ctx.train.speedMps * 3.6f >= 25f },
                    new() { text = "Hold S to bring the lever back to 0 and coast. Notice how little speed you lose: rolling resistance is small.",
                            check = ctx => Mathf.Abs(ctx.train.lever) < 0.02f && ctx.train.speedMps > 3f },
                    new() { text = "Keep holding S past 0 into BE (regenerative braking, 30 % or more). The motors now act as generators and slow the train.",
                            check = ctx => ctx.train.lever <= -0.28f && ctx.train.forceRegen > 20f },
                    new() { text = "Use regen and the A9 brake (Space) together to stop completely. Then release the brake (X).",
                            check = ctx => ctx.train.speedMps < 0.05f },
                }
            },
            new()
            {
                id = "stopping",
                title = "3 · Stopping at a marker",
                summary = "Arrive at Ghaziabad at speed and stop with the loco inside the green zone.",
                setup = new LessonSetup { s = 5600f, kmh = 75f, released = true },
                steps = new LessonStep[]
                {
                    new() { text = "You are running at 75 km/h towards Ghaziabad. The HUD shows \"Full-service stop\" \u2014 the distance you need. Keep an eye on it and on the limits ahead (60, then 30).",
                            check = ctx => ctx.train.routeDistance > 6350f },
                    new() { text = "Start braking early and gently: a little A9 (Space), and regen (S). Aim to be at 30 km/h as you reach the platform.",
                            check = ctx => ctx.train.routeDistance > 7150f && ctx.train.speedMps * 3.6f < 34f },
                    new() { text = "Now stop with the loco front inside the green zone next to the STOP board, and hold still for 3 seconds.",
                            check = ctx => ctx.journey != null && (ctx.journey.state == JourneyState.Stopped || ctx.journey.state == JourneyState.Completed) },
                }
            },
            new()
            {
                id = "signals",
                title = "4 · Reading the signals",
                summary = "Drive on the colour-light signals: green, double yellow, yellow and red \u2014 and never pass a red.",
                setup = new LessonSetup { s = 410f, kmh = 0f, released = true, signalsLesson = true },
                steps = new LessonStep[]
                {
                    new() { text = "Signals stand on the left of the line; the next one is shown at the top of your speed panel. Green means proceed. Get the train moving (X to release, then W).",
                            check = ctx => ctx.train.speedMps * 3.6f > 15f },
                    new() { text = "Automatic signals carry a white \"A\" plate; distant signals a \"P\". Drive on and pass the next signal \u2014 it must be showing a proceed aspect.",
                            check = ctx => ctx.passed > 0 },
                    new() { text = "Double yellow = attention: be prepared to pass the next signal at a restricted speed. Single yellow = caution: be prepared to stop at the next signal. Watch the aspects as you near Ghaziabad.",
                            check = ctx => ctx.signal.HasValue && (ctx.signal.Value.signal.aspect == Aspect.YY || ctx.signal.Value.signal.aspect == Aspect.YELLOW) },
                    new() { text = "Red = stop. Passing a signal at danger (a SPAD) is one of the most serious events on Indian Railways. Bring the train to a stand at Ghaziabad without passing a red.",
                            check = ctx => ctx.journey != null && (ctx.journey.state == JourneyState.Stopped || ctx.journey.state == JourneyState.Completed) },
                }
            },
        };

        public static Lesson LessonById(string id)
        {
            foreach (var l in Lessons)
                if (l.id == id) return l;
            return null;
        }

        public static LessonState CreateState(string id)
        {
            return new LessonState { id = id, step = 0, held = 0f, done = false, passed = 0 };
        }

        /// <summary>
        /// Advance the lesson. Returns "step" when a step was just completed,
        /// "done" at the end, else null.
        /// </summary>
        public static string UpdateLesson(LessonState state, LessonContext ctx, float dt)
        {
            if (state == null || state.done) return null;
            var lesson = LessonById(state.id);
            if (lesson == null) return null;
            var step = lesson.steps[state.step];

            var checkCtx = new LessonContext
            {
                train = ctx.train,
                journey = ctx.journey,
                signal = ctx.signal,
                passed = state.passed
            };

            if (step.check(checkCtx))
                state.held += dt;
            else
                state.held = 0f;

            if (state.held < Hold) return null;

            state.held = 0f;
            state.step++;
            if (state.step >= lesson.steps.Length)
            {
                state.done = true;
                return "done";
            }
            return "step";
        }
    }
}
