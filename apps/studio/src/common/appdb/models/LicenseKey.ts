import { LicenseStatus } from "@/lib/license";
import { Column, Entity, Not } from "typeorm";
import { ApplicationEntity } from "./application_entity";
import _ from 'lodash';
import globals from "@/common/globals";
import platformInfo from '@/common/platform_info'
import { isVersionLessThanOrEqual } from "@/common/version";

function daysInFuture(days = 14) {
  return new Date(new Date().setDate(new Date().getDate() + days))
}

/**
 * Unlocked edition (self-built binary): every install runs as Ultimate
 * without a license. The flag lives in `@/common/edition`; re-exported
 * here so license imports have one home.
 */
export { UNLOCKED_EDITION } from "@/common/edition";
import { UNLOCKED_EDITION } from "@/common/edition";

const UNLOCKED_VALID_UNTIL = new Date('2999-12-31T00:00:00.000Z');

/**
 * In-memory stand-in license shown when no real one computes as ultimate.
 * Never persisted, so the renderer's scheduled `updateAll` never sends it to
 * the license server (that iterates DB rows, not this object). Far-future
 * dates keep every reader of `status.license` (eg licenseDaysLeft) happy.
 */
function synthesizedUnlockedLicense(): LicenseKey {
    const key = new LicenseKey();
    key.email = 'unlocked edition';
    key.key = 'unlocked';
    key.validUntil = UNLOCKED_VALID_UNTIL;
    key.supportUntil = UNLOCKED_VALID_UNTIL;
    key.licenseType = 'PersonalLicense';
    key.maxAllowedAppRelease = null;
    return key;
}

/** Status computed purely from the stored license rows. */
export function computeKeysStatus(licenses: LicenseKey[]): LicenseStatus {
    const status = new LicenseStatus();
    status.condition = []
    const currentDate = new Date();
    const currentVersion = platformInfo.parsedAppVersion;

    // Do they have a license at all?
    if (licenses.length === 0) {
      status.edition = "community";
      status.condition.push("No license found");
      return status;
    }

    const currentLicense = _.orderBy(licenses, ["validUntil"], ["desc"])[0];
    status.license = currentLicense;

    // "Expired support date" indicates a paid lifetime license whose
    // support window has ended but is still valid for the version it was
    // sold against. Trial licenses are time-limited previews, not lifetime
    // licenses, so this condition does not apply to them.
    if (
      currentLicense.licenseType !== "TrialLicense" &&
      currentDate > currentLicense.supportUntil
    ) {
      status.condition.push("Expired support date");
    }

    // Is the license not valid?
    if (currentDate > currentLicense.validUntil) {
      status.edition = "community";
      status.condition.push("Expired valid date");
      return status;
    }

    // From here, we know that the license is still valid.
    // Is maxAllowedAppRelease nullish?
    if (_.isNil(currentLicense.maxAllowedAppRelease)) {
      status.edition = "ultimate";
      status.condition.push("No app version restriction");
      return status;
    }

    // Does the license allow the current app version?
    if (isVersionLessThanOrEqual(currentVersion, status.maxAllowedVersion)) {
      status.edition = "ultimate";
      status.condition.push("App version allowed");
      return status;
    }

    status.edition = "community";
    status.condition.push("App version not allowed");
    return status;
}

/**
 * Public entrypoint used by the license handlers, the plugin registry and
 * OfflineLicense: computeKeysStatus plus the unlocked-edition override.
 *
 * A computed status that is already ultimate and not a trial (a real paid or
 * offline-file license) keeps its details. Everything else — no rows, an
 * active or expired trial, an expired license — becomes ultimate with a
 * synthesized key. The `!isTrial` check matters: an active TrialLicense also
 * computes as ultimate, and keeping it would leak the whole trial UX (trial
 * card, "Free Trial" title suffix, expiry notifications).
 */
export function keysToStatus(licenses: LicenseKey[]): LicenseStatus {
    if (!UNLOCKED_EDITION) return computeKeysStatus(licenses);

    const status = computeKeysStatus(licenses);
    if (status.isUltimate && !status.isTrial) return status;

    status.edition = "ultimate";
    status.condition = ["Unlocked edition"];
    status.license = synthesizedUnlockedLicense();
    return status;
}


@Entity({ name: 'license_keys' })
export class LicenseKey extends ApplicationEntity {

  withProps(props: any) {
    console.log("merging props into me:", props)
    if (props) LicenseKey.merge(this, props);
    return this;
  }

  fromFile = false

  @Column({type: 'varchar', nullable: false})
  email: string

  @Column({type: 'varchar', nullable: false})
  key: string

  @Column({type: 'datetime', nullable: false})
  validUntil: Date

  @Column({type: 'datetime', nullable: false})
  supportUntil: Date

  @Column({ type: 'varchar', nullable: false })
  licenseType: 'TrialLicense' | 'PersonalLicense' | 'BusinessLicense'

  @Column({ type: 'json', nullable: true })
  maxAllowedAppRelease: { tagName: string }

  @Column({ type: 'datetime', nullable: true })
  invalidatedAt: Date | null

  /** Get all licenses except trial */
  static async all() {
    return await LicenseKey.findBy({ licenseType: Not("TrialLicense" as const) });
  }

  /** Delete all licenses except trial */
  static async wipe() {
    await LicenseKey.delete({ licenseType: Not("TrialLicense" as const) });
  }


  static async getLicenseStatus(): Promise<LicenseStatus> {
    const licenses = await LicenseKey.find();
    return keysToStatus(licenses)
  }

  public get active() : boolean {
    return this.validUntil && this.validUntil > new Date()
  }

  /**
   * Starts the free trial for anyone who has never had one, on every app
   * start: fresh installs, and existing Community users who never clicked
   * "Start free trial". Does nothing once a trial exists (even an expired
   * one) or when any other license is saved.
   * Returns true when a trial was started.
   */
  public static async startTrialIfNeverStarted(): Promise<boolean> {
    if ((await LicenseKey.count()) !== 0) return false
    await LicenseKey.createTrialLicense()
    return true
  }

  public static async createTrialLicense(validUntil = daysInFuture(globals.freeTrialDays), supportUntil = validUntil) {
    if ((await LicenseKey.count()) !== 0) {
      throw new Error("Not allowed");
    }

    const trialLicense = new LicenseKey();
    trialLicense.email = "trial_user";
    trialLicense.key = "fake";
    trialLicense.validUntil = validUntil;
    trialLicense.supportUntil = supportUntil;
    trialLicense.licenseType = "TrialLicense";
    await trialLicense.save();
    return trialLicense;
  }
}

