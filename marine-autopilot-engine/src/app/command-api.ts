import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AutopilotMode, AutopilotStatus, SimulationBenchResetRequest } from "@omi/marine-data-contract";
import type { Logger } from "./logger.js";
import type { EngageResult } from "./state-machine.js";
import type { AutopilotTuning } from "../types.js";

export interface AutopilotCommands {
  setMode(mode: AutopilotMode): void;
  engage(): EngageResult;
  disengage(): void;
  setTargetRad(rad: number): void;
  dodgeRad(rad: number): void;
  clearFault(): void;
  getStatus(): AutopilotStatus;
  getTuning(): AutopilotTuning;
  setTuning(partial: Partial<AutopilotTuning>): AutopilotTuning;
  emergencyStop(): void;
  driveTest(side: "port" | "stbd", seconds: number): EngageResult;
  resetSimulation(request: SimulationBenchResetRequest): EngageResult;
}

/** Read-only until a verified command authorization boundary exists. */
export class CommandApi {
  private server: Server | null = null;

  constructor(
    private readonly port: number,
    private readonly commands: AutopilotCommands,
    private readonly log: Logger,
    private readonly host = "127.0.0.1",
  ) {}

  start(): Promise<void> {
    if (this.host !== "127.0.0.1" && this.host !== "::1") {
      return Promise.reject(new Error("command API requires a loopback address"));
    }
    return new Promise((resolve, reject) => {
      this.server = createServer((req, res) => this.handle(req, res));
      this.server.once("error", reject);
      this.server.listen(this.port, this.host, () => {
        this.log.info(`command API listening on ${this.host}:${this.port}`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (!server) return;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    this.server = null;
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    if (req.method !== "GET") {
      this.sendJson(res, 403, { error: "command execution disabled" });
      return;
    }
    const path = (req.url ?? "").split("?")[0] ?? "";
    if (path.endsWith("/autopilots/_default/tuning")) {
      this.sendJson(res, 200, { ok: true, tuning: this.commands.getTuning() });
      return;
    }
    this.sendJson(res, 200, { ok: true, autopilot: this.commands.getStatus() });
  }

  private sendJson(res: ServerResponse, status: number, payload: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(payload));
  }
}
