import { BrowserRouter, Route, Routes } from "react-router-dom";
import { StoreProvider } from "./lib/store";
import { Shell } from "./components/Shell";
import { SimulationPage } from "./pages/Simulation";
import { PatientPage } from "./pages/Patient";
import { ResultsPage } from "./pages/Results";
import { PrivacyPage } from "./pages/Privacy";

export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<PatientPage />} />
            <Route path="simulazione" element={<SimulationPage />} />
            <Route path="risultati" element={<ResultsPage />} />
            <Route path="privacy" element={<PrivacyPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </StoreProvider>
  );
}
