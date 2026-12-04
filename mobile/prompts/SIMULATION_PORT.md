# Agent prompt: simulation port (JS -> C#)

Use this prompt when porting a web simulation module to C# for the Unity app.

---

## Context

You are porting simulation modules from the Bharat Rail Simulator web game
(JavaScript, in `../web/simulation/`) to the Unity mobile app (C#, in
`Assets/_Game/Scripts/Simulation/`).

**The web version is always correct.** Your C# code must produce identical
numerical output for the same inputs.

## Rules

1. **Read the JS source first.** Understand every line before writing C#.
2. **Keep the same function signatures** (adapted to C# conventions: PascalCase
   methods, camelCase locals, `float` not `double`).
3. **No Unity-specific imports** in simulation files except `UnityEngine.Mathf`.
   These must be pure logic, testable without a running Unity scene.
4. **Port line by line.** Don't "improve" or refactor the logic. The JS version
   has 126 passing tests and months of tuning. Match it exactly.
5. **Constants from JSON.** Physics constants (TE curves, Davis coefficients,
   brake rates) come from `Data/Config/*.json`, not hardcoded in C#.
6. **Golden tests.** After porting, load the golden test cases from
   `Tests/EditMode/TestData/` and assert your output matches within 1e-6.
7. **Document differences.** If C# `float` precision causes a difference vs JS
   `double`, document it in `docs/PORT_LOG.md` with the magnitude.

## Porting pattern

```csharp
// JS:
// export function stepTrain(state, inputs, dt, options = {}) {
//   const { grade = 0, mu = 1, extraBrake = 0 } = options;
//   ...
// }

// C#:
public static class TrainSimulation
{
    public struct StepOptions
    {
        public float grade;
        public float mu;
        public float extraBrake;
    }

    public static void StepTrain(TrainState state, TrainInputs inputs,
                                  float dt, StepOptions options = default)
    {
        float grade = options.grade;
        float mu = options.mu == 0f ? 1f : options.mu;
        float extraBrake = options.extraBrake;
        // ... line-by-line port
    }
}
```

## Golden test pattern

```csharp
[TestFixture]
public class PhysicsGoldenTests
{
    private static TestCase[] LoadCases()
    {
        var json = File.ReadAllText("Assets/_Game/Tests/EditMode/TestData/physics-cases.json");
        return JsonUtility.FromJson<TestCaseArray>(json).cases;
    }

    [Test]
    public void StepTrain_MatchesWeb([ValueSource(nameof(LoadCases))] TestCase c)
    {
        var state = c.ToTrainState();
        var inputs = c.ToTrainInputs();
        var options = c.ToStepOptions();

        TrainSimulation.StepTrain(state, inputs, c.dt, options);

        Assert.AreEqual(c.expected.speed, state.speed, 1e-6f, "speed");
        Assert.AreEqual(c.expected.bpPressure, state.bpPressure, 1e-6f, "BP");
        Assert.AreEqual(c.expected.bcPressure, state.bcPressure, 1e-6f, "BC");
    }
}
```

## Order of porting

1. `routeMath.js` -> `RouteMath.cs` (everything depends on route sampling)
2. `trainSimulation.js` -> `TrainSimulation.cs` (the physics core)
3. `journeyManager.js` -> `JourneyManager.cs`
4. `signalling.js` -> `Signalling.cs`
5. `kavach.js` -> `Kavach.cs`
6. `vcd.js` -> `Vcd.cs`
7. The rest in any order

After each module: update `docs/PORT_LOG.md`, run golden tests, commit.
