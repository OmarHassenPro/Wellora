import { useEffect, useRef, useState } from "react";
import { useApp } from "../context/AppContext";
import { Dialog, Icon, Panda } from "./UI";

const farewell =
  "I hereby return the ceremonial bamboo spoon to the panda pantry.";
const tasks = [
  {
    title: "Are you sure?",
    note: "Panda would like that on the record.",
    choices: ["Sure am", "Quite sure"],
  },
  {
    title: "Which of these means yes?",
    note: "All four are correct. Panda's answer key insists on B.",
    choices: ["A. Absolutely", "B. Indeed", "C. Certainly", "D. Of course"],
    correct: 1,
  },
  { title: "Stamp the exit slip", button: "Stamp it" },
  {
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
    title: "Choose a parting snack",
    choices: ["Dates", "Popcorn", "Bamboo crisps"],
  },
  {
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
  const [step, setStep] = useState(-1);
  const [entry, setEntry] = useState("");
  const [taps, setTaps] = useState(0);
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const heading = useRef(null);
  const isRenewal = request.action === "stop-renewal";
  const title = isRenewal ? "Cancel automatic renewal" : "Cancel subscription";
  const confirm = isRenewal ? "Turn off renewal" : "End Pro now";
  const consequence = isRenewal
    ? `You keep Pro through ${request.endDate}. Your plan then returns to Free.`
    : request.plan === "lifetime"
      ? "This ends your lifetime access immediately. Returning to Pro would require a new plan. Your saved data stays in your account."
      : "Your account switches to Free immediately. Your recipes, plans and logs stay saved.";
  useEffect(() => {
    if (step >= 0 || done) heading.current?.focus();
  }, [step, done]);

  async function finish() {
    if (busy) return;
    setBusy(true);
    setHint("");
    try {
      await mutate("/billing/cancel", {
        plan: request.plan,
        action: request.action,
      });
      setDone(true);
    } catch (error) {
      setHint(error.message);
    } finally {
      setBusy(false);
    }
  }

  function advance(choice) {
    const task = tasks[step];
    if (task.correct !== undefined && choice !== task.correct) {
      setHint("An excellent yes. Panda has circled B in red ink.");
      return;
    }
    if (task.answer && entry.trim() !== task.answer) {
      setHint("Panda’s hint: the integrand is 1 at zero. What’s g′(0)?");
      return;
    }
    if (
      task.phrase &&
      entry.trim().toLowerCase() !== task.phrase.toLowerCase()
    ) {
      setHint("Type or paste the words shown above.");
      return;
    }
    if (task.taps && taps + 1 < task.taps) {
      setTaps(taps + 1);
      return;
    }
    setHint("");
    setEntry("");
    setTaps(0);
    if (step === tasks.length - 1) void finish();
    else setStep(step + 1);
  }

  const task = tasks[step];
  const mood = done ? "crying" : task ? "mischief" : "sad";
  return (
    <Dialog
      show
      scrollable
      onHide={() => {
        if (!busy) onClose();
      }}
      title={title}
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
              <small>
                Task {step + 1} of {tasks.length}
              </small>
              <progress
                value={step + 1}
                max={tasks.length}
                aria-label="Panda challenge progress"
              />
              <h3 ref={heading} tabIndex={-1}>
                {task.title}
              </h3>
              {task.note && <p>{task.note}</p>}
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
              <button
                className="btn-soft"
                disabled={busy}
                onClick={() => setStep(0)}
              >
                <Icon name="spark" size={16} /> Play Panda’s 15-step farewell
              </button>
            </>
          )}
          {hint && (
            <p role="alert" className="form-error">
              {hint}
            </p>
          )}
          <div className="dialog-actions">
            <button className="btn-soft" disabled={busy} onClick={onClose}>
              Keep my plan
            </button>
            <button
              className={task ? "btn-soft farewell-skip" : "btn-primary"}
              disabled={busy}
              onClick={finish}
            >
              {busy ? "Saving…" : task ? `Skip · ${confirm}` : confirm}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
