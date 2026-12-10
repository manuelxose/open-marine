import { TestBed } from '@angular/core/testing';
import type { SimulationRun, SimulationScenarioDocument } from '@omi/marine-data-contract';
import { SimulationApiService } from '../../data-access/simulation/simulation-api.service';
import { SimulationFacadeService } from './simulation-facade.service';

const scenario = (id: string, channel: string) =>
  ({ id, parameters: [], channels: [{ id: channel, canonicalUnit: 'V' }] }) as unknown as SimulationScenarioDocument;

describe('SimulationFacadeService joining a run under way', () => {
  it('shows the channels of the running scenario and follows its clock', async () => {
    const run = { id: 'r1', scenarioId: 'b', status: 'running', simulatedTimeMs: 200_000 } as SimulationRun;
    const calls: unknown[][] = [];
    const api = {
      loadScenarios: async () => [scenario('a', 'elec.voltage'), scenario('b', 'nav.sog')],
      loadRuns: async () => [run],
      getRun: async () => run,
      connectEvents: () => undefined,
      disconnectEvents: () => undefined,
      loadSamples: async (...args: unknown[]) => {
        calls.push(args);
        return [{ runId: 'r1', tick: 4001, simulatedTimeMs: 200_050, samples: [{ channelId: 'nav.sog', value: 3, quality: 'good' }] }];
      },
    };
    TestBed.configureTestingModule({ providers: [{ provide: SimulationApiService, useValue: api }] });
    const facade = TestBed.inject(SimulationFacadeService);
    await new Promise((resolve) => setTimeout(resolve, 700));

    expect([...facade.channelDefinitions().keys()]).toEqual(['nav.sog']);
    expect(calls[0]).toEqual(['r1', 0, 5000, 190_000]);
    expect(facade.activeRun()?.simulatedTimeMs).toBe(200_050);

    facade.selectScenario('a');
    expect([...facade.channelDefinitions().keys()]).toEqual(['nav.sog']);
    facade.disconnectRun();
    expect([...facade.channelDefinitions().keys()]).toEqual(['elec.voltage']);
  });
});
