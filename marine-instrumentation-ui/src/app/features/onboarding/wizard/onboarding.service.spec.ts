import { TestBed } from '@angular/core/testing';
import { OnboardingService } from './onboarding.service';

describe('OnboardingService', () => {
  beforeEach(() => localStorage.clear());

  const create = () => TestBed.inject(OnboardingService);

  it('shows the wizard on first run', () => {
    expect(create().snapshot.completed).toBe(false);
  });

  it('skip marks onboarding completed and persists it', () => {
    create().skip();
    expect(localStorage.getItem('omi-onboarding-completed')).toBe('true');
  });

  it('honours the legacy omi-onboarded key from the removed route flow', () => {
    localStorage.setItem('omi-onboarded', 'true');
    expect(create().snapshot.completed).toBe(true);
  });

  it('reset clears both keys', () => {
    localStorage.setItem('omi-onboarded', 'true');
    const service = create();
    service.reset();
    expect(service.snapshot.completed).toBe(false);
    expect(localStorage.getItem('omi-onboarded')).toBeNull();
  });
});
