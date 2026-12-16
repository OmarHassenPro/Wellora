import { useEffect, useRef, useState } from "react";
import { useApp } from "../../context/AppContext";
import { Dialog, Icon, Panda } from "../shared/UI";

const farewell =
  "I hereby return the ceremonial bamboo spoon to the panda pantry.";
// Task order determines the next dialog.
const tasks = [
  {
    title: "Why are you leaving?",
    choices: [
      "I hate health",
      "I don't like food",
      "I want to make Bamboo cry",
      "I only came for the dumplings",
      "Something else",
    ],
  },
  {
    // The accepted answer is the option index, not its label.
    title: "Which of these means yes?",
    note: "All four are correct. Panda's answer key insists on B.",
    choices: ["A. Absolutely", "B. Indeed", "C. Certainly", "D. Of course"],
    correct: 1,
  },
  {
    title: "Assemble Bamboo’s last sandwich",
    note: "Start with bread, add lettuce, then put the lid on.",
    sequence: ["Bread", "Lettuce", "Lid"],
    choices: ["Lid", "Bread", "Lettuce"],
  },
  {
    // Keep each prompt paired with its own choices.
    title: "Who gets the last dumpling?",
    choices: ["Panda", "The chef", "Split it"],
  },
  { title: "Return the imaginary spoon", button: "Hand over the spoon" },
  { title: "Sign the bamboo register", phrase: "Bamboo" },
  {
    title: "Choose a farewell soundtrack",
    choices: ["Tiny violin", "Rain on a wok", "One dramatic gong"],
  },
  { title: "Ring the kitchen bell twice", taps: 2, button: "Ring bell" },
  {
    title: "How sad should Panda look?",
    choices: ["One tear", "Two tears", "Call the mop"],
  },
  {
    title: "Panda’s calculus final",
    note: "Is F differentiable at 0? If it is, find F′(0).",
    answer: "67",
  },
  {
    title: "Set the drama level",
    note: "Bamboo needs to know how loudly to sob.",
    slider: true,
  },
  {
    // Repeated confirmation belongs to the optional sequence.
    title: "Are you really, really sure?",
    choices: ["Still sure", "Sure with extra emphasis"],
  },
  { title: "Sign the grand declaration", phrase: farewell },
  {
    title: "Give Panda a send-off",
    choices: ["Wave goodbye", "Offer a hug", "Salute the chef"],
  },
  {
    title: "One last drumroll",
    note: "The kitchen committee has finished its paperwork.",
    button: "Finish the challenge",
  },
];

const popupTitles = ["One more step", "Almost there", "One last thing"];

// Keep the visual equation separate from the challenge answer logic.
function FarewellEquation() {
  return (
    <div className="farewell-equation">
      <math display="block">
        <mi>g</mi>
        <mo>(</mo>
        <mi>x</mi>
        <mo>)</mo>
        <mo>=</mo>
        <mi>arctan</mi>
        <mo>(</mo>
        <msup>
          <mn>4</mn>
          <mn>3</mn>
        </msup>
        <mi>x</mi>
        <mo>+</mo>
        <mn>3</mn>
        <mi>sin</mi>
        <mo>(</mo>
        <mi>x</mi>
        <mo>)</mo>
        <mo>+</mo>
        <msup>
          <mi>x</mi>
          <mn>5</mn>
        </msup>
        <mo>)</mo>
      </math>
      <math display="block">
        <mi>F</mi>
        <mo>(</mo>
        <mi>x</mi>
        <mo>)</mo>
        <mo>=</mo>
        <msubsup>
          <mo>∫</mo>
          <mn>0</mn>
          <mrow>
            <mi>g</mi>
            <mo>(</mo>
            <mi>x</mi>
            <mo>)</mo>
          </mrow>
        </msubsup>
        <mfrac>
          <mrow>
            <msup>
              <mrow>
                <mo>(</mo>
                <mn>1</mn>
                <mo>+</mo>
                <msup>
                  <mi>t</mi>
                  <mn>2</mn>
                </msup>
                <mo>)</mo>
              </mrow>
              <mn>3</mn>
            </msup>
            <msup>
              <mi>e</mi>
              <msup>
                <mi>t</mi>
                <mn>4</mn>
              </msup>
            </msup>
            <mi>cos</mi>
            <mo>(</mo>
            <msup>
              <mi>t</mi>
              <mn>3</mn>
            </msup>
            <mo>)</mo>
          </mrow>
          <mrow>
            <mn>1</mn>
            <mo>+</mo>
            <msup>
              <mi>ln</mi>
              <mn>2</mn>
            </msup>
            <mo>(</mo>
            <mn>1</mn>
            <mo>+</mo>
            <msup>
              <mi>t</mi>
              <mn>2</mn>
            </msup>
            <mo>)</mo>
          </mrow>
        </mfrac>
        <mi mathvariant="normal">d</mi>
        <mi>t</mi>
      </math>
    </div>
  );
}

export default function CancelMembership({ request, onClose }) {
  const { mutate } = useApp();
  // A negative step represents the initial confirmation.
  const [step, setStep] = useState(-1);
  const [nextStep, setNextStep] = useState(null);
  const [drama, setDrama] = useState(50);
  const [entry, setEntry] = useState("");
  // Track partial progress within the active task.
  const [taps, setTaps] = useState(0);
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  // Use the position after the last task for completion.
  const done = step === tasks.length;
  const heading = useRef(null);
  // Stopping renewal preserves access until expiry.
  const isRenewal = request.action === "stop-renewal";
  const title = isRenewal ? "Cancel automatic renewal" : "Cancel subscription";
  // Match the action label to its billing consequence.
  const confirm = isRenewal ? "Turn off renewal" : "End Pro now";
  const consequence = isRenewal
    ? `You keep Pro through ${request.endDate}. Your plan then returns to Free.`
    : request.plan === "lifetime"
      ? "This ends your lifetime access immediately. Returning to Pro would require a new plan. Your saved data stays in your account."
      : "Your account switches to Free immediately. Your recipes, plans and logs stay saved.";
  useEffect(() => {
    // Move keyboard focus to each new question or confirmation.
    if (step >= 0 || done) heading.current?.focus();
  }, [step, done]);

  // Reset the previous answer between dialog transitions.
  function reopen() {
    if (nextStep === null) return;
    setHint("");
    setEntry("");
    // Start each task with a fresh sequence position.
    setTaps(0);
    setStep(nextStep);
    // Consume the queued step once per dialog transition.
    setNextStep(null);
  }

  // All completion paths share the same subscription request.
  async function finish() {
    if (busy || nextStep !== null) return;
    setBusy(true);
    // Clear previous guidance before another attempt.
    setHint("");
    try {
      await mutate("/billing/cancel", {
        // Send the plan the member saw so the server can detect changes.
        plan: request.plan,
        // Keep the original cancellation choice independent of the optional challenge answers.
        action: request.action,
      });
      // The index after the final task opens the success view.
      setNextStep(tasks.length);
    } catch (error) {
      setHint(error.message);
    } finally {
      setBusy(false);
    }
  }

  // Validate the current answer before scheduling a transition.
  function advance(choice) {
    // Ignore repeat clicks while the dialog switches tasks.
    if (busy || nextStep !== null) return;
    const task = tasks[step];
    // Only tasks with a designated answer enforce a particular choice.
    if (task.correct !== undefined && choice !== task.correct) {
      setHint("An excellent yes. Panda has circled B in red ink.");
      return;
    }
    // The tap count doubles as the next sequence index.
    if (task.sequence) {
      if (task.choices[choice] !== task.sequence[taps]) {
        setHint("Bamboo asks you to follow the recipe.");
        return;
      }
      // Include the current tap before deciding whether to advance.
      if (taps + 1 < task.sequence.length) {
        setTaps(taps + 1);
        setHint("");
        return;
      }
    }
    if (task.answer && entry.trim() !== task.answer) {
      setHint("Panda’s hint: the integrand is 1 at zero. What’s g′(0)?");
      return;
    }
    // Ignore capitalization and surrounding whitespace in phrase tasks.
    if (
      task.phrase &&
      entry.trim().toLowerCase() !== task.phrase.toLowerCase()
    ) {
      // Keep the current task active after a mismatch.
      setHint("Type or paste the words shown above.");
      return;
    }
    if (task.taps && taps + 1 < task.taps) {
      setTaps(taps + 1);
      return;
    }
    // Only the final task submits the cancellation here.
    if (step === tasks.length - 1) void finish();
    else setNextStep(step + 1);
  }

  const task = tasks[step];
  // Completion takes priority over the current task's expression.
  const mood = done ? "crying" : task ? "mischief" : "sad";
  return (
    <Dialog
      key={step}
      show={nextStep === null}
      onExited={reopen}
      scrollable
      onHide={() => {
        // Keep the dialog open until the billing request finishes.
        if (!busy) onClose();
      }}
      title={task ? popupTitles[step % popupTitles.length] : title}
      headerAction={
        task && (
          <button
            type="button"
            className="btn-soft farewell-skip"
            // Make the consequence of skipping clear to screen readers.
            aria-label="Skip farewell and confirm cancellation"
            disabled={busy}
            onClick={finish}
          >
            {busy ? "Saving…" : "Skip"}
          </button>
        )
      }
      className="membership-farewell"
    >
      <div className="farewell-scene" data-mood={mood}>
        <Panda expression={mood === "mischief" ? "happy" : "sad"} size={72} />
        {mood === "mischief" && <span aria-hidden="true">Mwahaha!</span>}
        {mood === "crying" && <i aria-hidden="true" />}
      </div>
      {done ? (
        <>
          <h3 ref={heading} tabIndex={-1}>
            {isRenewal ? "Renewal is off" : "You’re on Free"}
          </h3>
          <p>
            {isRenewal
              ? consequence
              : "Your Pro subscription has ended. Your account and saved data are still here."}
          </p>
          <button className="btn-primary" onClick={onClose}>
            Back to my plan
          </button>
        </>
      ) : (
        <>
          {task ? (
            <>
              <h3 ref={heading} tabIndex={-1}>
                {task.title}
              </h3>
              {task.note && <p>{task.note}</p>}
              {task.sequence && (
                <p role="status">
                  {taps
                    ? `Sandwich so far · ${task.sequence.slice(0, taps).join(" + ")}`
                    : "Your plate is empty."}
                </p>
              )}
              {task.slider && (
                <label className="farewell-phrase">
                  Drama level · {drama}%
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={drama}
                    // Keep the playful response separate from billing state.
                    onChange={(event) => setDrama(event.target.value)}
                  />
                </label>
              )}
              {task.answer && (
                <>
                  <FarewellEquation />
                  <label className="farewell-phrase">
                    Your answer
                    <input
                      value={entry}
                      disabled={busy}
                      autoComplete="off"
                      inputMode="numeric"
                      onChange={(event) => setEntry(event.target.value)}
                      onKeyDown={(event) => {
                        // Submit the current answer from the keyboard.
                        if (event.key === "Enter") advance();
                      }}
                    />
                  </label>
                </>
              )}
              {task.phrase && (
                <label className="farewell-phrase">
                  Type or paste this sentence <q>{task.phrase}</q>
                  <input
                    // Reuse one answer field across text challenges.
                    value={entry}
                    disabled={busy}
                    autoComplete="off"
                    onChange={(event) => setEntry(event.target.value)}
                  />
                </label>
              )}
              <div className="farewell-choices">
                {task.choices ? (
                  task.choices.map((label, index) => (
                    <button
                      key={label}
                      className="btn-soft"
                      disabled={busy}
                      // Compare option positions rather than displayed wording.
                      onClick={() => advance(index)}
                    >
                      {label}
                    </button>
                  ))
                ) : (
                  <button
                    className="btn-soft"
                    disabled={busy}
                    onClick={() => advance()}
                  >
                    {task.answer
                      ? "Check answer"
                      : task.slider
                        ? "Set the drama"
                        : task.button || "Submit signature"}
                    {task.taps ? ` (${taps}/${task.taps})` : ""}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <h3>Leaving the panda club?</h3>
              <p>{consequence}</p>
            </>
          )}
          {hint && (
            <p role="alert" className="form-error">
              {hint}
            </p>
          )}
          {!task && (
            <div className="dialog-actions">
              <button className="btn-soft" onClick={onClose}>
                Keep my plan
              </button>
              <button className="btn-primary" onClick={() => setNextStep(0)}>
                {confirm}
              </button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
