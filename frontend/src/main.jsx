import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "bootstrap/dist/css/bootstrap.min.css";
import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-500.css";
import "@fontsource/poppins/latin-600.css";
import "@fontsource/poppins/latin-700.css";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./styles/styles.css";
import "./styles/editorial.css";
import "./styles/integration.css";
import App from "./App";
import { AppProvider } from "./context/AppContext";
// Catch rendering failures above the router so a broken page can offer recovery.
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: false };
  }
  // Switch to the fallback on the next render instead of retrying the failing subtree.
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    if (this.state.error)
      return (
        <main className="fatal-error">
          <h1>Let’s take a little pause.</h1>
          <p>
            Something interrupted this page. Reload to try again. Your saved
            records are saved on the Wellora server.
          </p>
          <button onClick={() => window.location.reload()}>
            Reload Wellora
          </button>
        </main>
      );
    return this.props.children;
  }
}
// Convert older hash links without adding a browser history entry.
if (location.pathname === "/" && location.hash.startsWith("#/")) {
  history.replaceState(null, "", location.hash.slice(1));
}
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AppProvider>
          <App />
        </AppProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
);
