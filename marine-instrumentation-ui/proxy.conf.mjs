// `ng serve` has no routes of its own: the proxy hook answers the UI's "start the chart engine" request here.
import { CHART_ENGINE_START_PATH, handleChartEngineStart } from '../scripts/chart-engine-launcher.mjs';

export default {
  [CHART_ENGINE_START_PATH]: {
    target: 'http://localhost:8088', // required by Vite, never reached: bypass ends the response
    bypass: async (req, res) => {
      await handleChartEngineStart(req, res);
      return req.url;
    },
  },
};
