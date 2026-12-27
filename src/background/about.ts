// Was Linus-Suche unter «Über» von sich sagt: im eigenen Dialog «Einstellungen» und, über das
// Über-Gespräch, in denen der anderen Linus-Add-ins. Die eine Stelle, die Change-Log, Pakete,
// Vermerk und Lizenz zusammenträgt. Ob es Neueres gibt, liest Linus-Suche aus den
// veröffentlichten Versionen ihres Repositories (published-changelog.ts).
import libraries from 'virtual:libraries'
import license from '../../LICENSE?raw'
import notice from '../../NOTICE?raw'
import installed from '../changelog.json'
import { buildAbout, type LinusAbout, publishedWithin } from '../linus-common/about'

export const REPOSITORY = 'https://github.com/lod911/thunderbird-search-addin'

const LICENSE_NOTE =
  'Linus-Suche ist freie Software unter der GNU General Public License, Version 3 oder später. Du darfst sie nutzen, weitergeben und ändern, solange dieser Vermerk erhalten bleibt und alles, was darauf aufbaut, unter derselben Lizenz steht. Es gibt keine Gewährleistung.'

/**
 * @param name So heisst das Add-in in Thunderbird
 * @param version Die installierte Version laut Manifest
 * @param loadPublished Die veröffentlichten Versionen, aus dem Netz
 */
export async function describeAbout(
  name: string,
  version: string,
  loadPublished: () => Promise<unknown>,
): Promise<LinusAbout> {
  return buildAbout({
    name,
    version,
    repository: REPOSITORY,
    licenseNote: LICENSE_NOTE,
    notice,
    license,
    installed,
    published: await publishedWithin(loadPublished),
    libraries,
  })
}
