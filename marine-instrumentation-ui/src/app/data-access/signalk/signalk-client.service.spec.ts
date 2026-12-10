import { AisNavStatus } from '../../core/models/ais.model';
import { SignalKClientService } from './signalk-client.service';

describe('SignalKClientService AIS status', () => {
  it('reads the words the Signal K server sends for AIS status', () => {
    const client = Object.create(SignalKClientService.prototype) as { parseAisState(value: unknown): AisNavStatus | undefined };
    const words: [string, AisNavStatus][] = [
      ['motoring', AisNavStatus.UnderWayUsingEngine],
      ['anchored', AisNavStatus.AtAnchor],
      ['not under command', AisNavStatus.NotUnderCommand],
      ['restricted manouverability', AisNavStatus.RestrictedManeuverability],
      ['constrained by draft', AisNavStatus.ConstrainedByDraft],
      ['moored', AisNavStatus.Moored],
      ['aground', AisNavStatus.Aground],
      ['fishing', AisNavStatus.EngagedInFishing],
      ['sailing', AisNavStatus.UnderWaySailing],
      ['ais-sart', AisNavStatus.AISSART],
      ['default', AisNavStatus.NotDefined],
    ];
    for (const [word, status] of words) expect(client.parseAisState(word)).toBe(status);
    expect(client.parseAisState(5)).toBe(AisNavStatus.Moored);
  });
});
