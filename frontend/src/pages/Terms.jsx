import { Link } from "react-router-dom";
import { Brand } from "../components/shared/UI";

// Keep the effective date in sync with termsVersion.
export default function Terms() {
  return (
    <main className="auth-reset legal-notice panel">
      <Brand />
      <h1>Terms of Service and Privacy Notice</h1>
      {/* Keep the visible version aligned with the acceptance check used by Coach. */}
      <p>Version 1 · Effective 3 December 2026 · Wellora project team</p>

      {/* Keep the age requirement aligned with the registration form. */}
      <h2>Your account</h2>
      <p>
        Wellora is a nutrition, meal planning and activity tool for adults aged
        18 or older. Use accurate account information, keep your sign-in details
        private, and upload only content you have the right to share. The
        classroom demo is shared. Use a personal account for private records.
      </p>

      <h2>Recipes, estimates and membership</h2>
      <p>
        Calories, macros, activity and grocery prices are estimates. Verify
        ingredient labels, allergens, package sizes and prices before relying on
        them. Wellora offers general information for planning and tracking. For
        medical or dietary decisions, consult a qualified professional. This
        project uses a demonstration checkout and does not collect payment card
        details or charge money.
      </p>

      <h2>Data we use to operate Wellora</h2>
      <p>
        Wellora stores your account details, settings, journal entries, meal
        plans, shopping records and any private photos you save. We use these to
        operate your account, keep it secure, provide the features you choose
        and respond to support or catalogue reports. MongoDB Atlas hosts app
        records. A configured email service receives your address and recovery
        message when you request password recovery.
      </p>
      {/* Update this disclosure if the session metadata changes. */}
      <p>
        For personal accounts, we record the browser and operating system,
        sign-in time and approximate location for each active session. We look
        up the location from the network address on our server and save the
        resulting city or country with the session. The sign-in list requires
        your password. Its entries expire with the sessions they describe.
      </p>

      <h2>AI features</h2>
      <p>
        Using Send or Estimate sends the information needed for that request to
        a configured AI provider. That may include a Coach message and recent
        chat context, a food description, or the cropped meal photo you choose.
        If AI target balancing is enabled, it sends calorie and macro values.
        Weekly recipe ranking can send recipe candidates, estimated fit, budget
        and number of diners. Wellora does not automatically attach your whole
        journal, account details or stored photos to those requests. Providers
        may process requests outside Tunisia under their own data policies.
        Avoid including identifying or sensitive details in prompts or photos.
        Manual tools are available without sending personal content to AI.
      </p>
      {/* Match provider disclosures to the backend's routing rules. */}
      <p>
        Google may use Free Gemini API requests and responses to improve its
        products. Wellora uses Free Gemini for predefined suggestions and
        reference estimates. For your own messages, photos and profile-based
        calculations, Wellora uses providers enabled for those requests. See the
        published data policies from{" "}
        <a
          href="https://ai.google.dev/gemini-api/terms#unpaid-services"
          target="_blank"
          rel="noopener noreferrer"
        >
          Google Gemini
        </a>
        ,{" "}
        <a
          href="https://console.groq.com/docs/your-data"
          target="_blank"
          rel="noopener noreferrer"
        >
          Groq
        </a>
        ,{" "}
        <a
          href="https://developers.cloudflare.com/workers-ai/platform/data-usage/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Cloudflare Workers AI
        </a>
        ,{" "}
        <a
          href="https://openrouter.ai/privacy"
          target="_blank"
          rel="noopener noreferrer"
        >
          OpenRouter
        </a>
        , and{" "}
        <a
          href="https://docs.z.ai/legal-agreement/privacy-policy"
          target="_blank"
          rel="noopener noreferrer"
        >
          Z.ai
        </a>{" "}
        for eligible text requests when that backup is enabled
        .
      </p>

      {/* Keep optional training consent separate from account acceptance. */}
      <h2>Service improvement and model training</h2>
      <p>
        Wellora may use anonymous aggregate statistics and synthetic examples to
        evaluate and improve its features, including model training. Wellora
        does not currently use your private messages, photos or journal records
        to train its models. Before using personal content for training, Wellora
        would ask for a separate, optional permission explaining which content
        would be used, who would receive it and how to withdraw permission.
        Creating an account is independent of that choice. AI providers process
        information under their published data policies.
      </p>

      <h2>Your choices and rights</h2>
      <p>
        You can review and update your profile, export a copy of your data and
        delete a personal account under Profile → Account data. The core
        planning and logging tools are available without submitting personal
        content to an AI provider. Wellora will show updated terms for review
        when a new version requires acceptance.
      </p>
      {/* Return through the app router without reloading the page. */}
      <Link to="/">Return to Wellora</Link>
    </main>
  );
}
