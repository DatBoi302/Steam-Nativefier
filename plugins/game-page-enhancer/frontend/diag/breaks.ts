/**
 * "Break it on purpose" (Developer tools): each switch brings a bug we already had back, so Run diagnostics can be shown to catch it.
 * Not saved anywhere: a UI reload clears both.
 *   pticon     our play time box carries another icon than Steam's
 *   twins      two toasts right after each other get the time of one
 *   selectors  Steam's class names do not resolve (every bag lookup comes back empty)
 *   folder     the folder window gets `strInitialFile: undefined`, which makes Steam open nothing
 *   deaf       the report cannot hear what the plugin logs (as on every PC without developer mode, up to v0.4.2)
 *   layers     our windows are stacked the wrong way round
 *   wrongpage  the install window's settings buttons open the first page of Stores
 *   pausebtn   the buttons of Steam's Downloads page do nothing for our downloads (as before the queue)
 *   stores     two store downloads seem to run at once, and Epic seems to refuse the sign-in of a starting game; a drive that is not connected seems to be there
 *   xbox       what Windows has installed is not read, a refused start and a failed install are not explained, every Xbox achievement reads as locked
 *   uninstwait the uninstall window stays open until the game is gone
 *   orphan     a download whose game left the library is put on Steam's Downloads page
 *   stray      a download whose game left the library runs on, and a finished one is forgotten before its game is set up
 *   halfstart  a game whose update is half done can be started
 *   cloudwait  a game waits for its cloud save as long as that takes
 *   uninstgone an uninstall is forgotten when Steam's window reloads, and its game can be started meanwhile
 *   slow       the time for a run is up at once
 *   scrollmem  a page left without scrolling keeps the place of the page before it, and scrolling is not heard
 *   signin     a sign-in in a freshly started store browser stops listening for the answer
 *   reflection a theme that hides or resizes the reflection under Recent Games gets a store mark on the play button
 *   barfill    the button in the store view's address bar is written again on every look, and clicks on it get lost
 *   squares    the squares beside Developer do not say what they stand for
 *   overlays   a picture that arrives gets no mark of its store, the stores have no logo, a pick is not taken over
 *   homebrew   the plugin and theme list is not sorted, and a card does not move to the side
 *   slowpage   our work while a game page opens takes a second longer
 *   rowleft    the page menu leaves its grid row on Steam's page when it closes
 *   floatroom  a title that a theme lets float lies on the first news
 *   barhide    a theme that sets how the play bar's values are laid out brings back the ones ours replace (reload the page after it)
 *   ground     a theme that colours only the page is read from Steam's grey dialog
 *   row        the page menu stays where a theme's grid puts it
 *   feed       our News without the classes of Steam's Activity
 *   burger     the page menu's button stays in a tab row the theme hides
 *   theme      our style sheets keep their own greys
 *   answers    a Test button does not say what came out
 *   offers     a store's own folder is offered as a folder to look in
 *   history    pages of the store window are not remembered
 *   places     the settings have a tab with two switches, called like another page
 *   slowbar    the play bar searches the whole window in every frame, and forgets all numbers of a game but the last
 *   console    the option that closes an emulator with its game is never added, and disc fingerprints are worked out wrong
 *   retro      every achievement of a console game reads as locked, and a game taken from the search is not kept
 *   edge       a page menu button below the edge of the window counts as hidden
 *   artsharp   a picture Steam also has in double size counts as a new picture
 *   replay     a switch on the page menu plays the whole page again, and the Links box does not hear of a change
 *   look       Steam's button look is copied without putting right what cannot be read
 *   chosen     a theme's button picture lies over the colour of what is chosen
 *   achbox     the Achievements box is missing on the page menu's Game tab
 *   faint      links a theme writes too dim stay as they are
 *   pbmask     the play bar's symbols are looked at once per start, not after another theme (white squares in Zehn)
 *   dialog     a theme that forgot Steam's dialogs leaves our windows blue-grey under its own buttons
 *   stock      a theme that forgot Steam's buttons leaves ours blue-grey, and tabs get its round corners
 *   oddmatch   a damaged saved match (its name is no text) reaches the game page
 *   tri        no state of a per-game switch is marked
 *   linkown    a shortcut the user linked to its store is treated as one of ours (updates, uninstalls)
 *   artother   a picture the chosen source does not have is not looked for in the other one
 *   overwin    a window over the game page counts as a theme that hides the row
 *   pttell     Steam refuses the play times
 *   artfoot    the artwork window does not adapt to a small Steam window
 *   watchers   old collections of Steam are never let go
 *   datafile   a damaged data file is written over
 *   ptone      Steam is told the play times without its second list
 *   peek       the big artwork preview does not notice that its small picture is gone
 *   twice      a game that is in Steam already is added again
 *   stall      the stall recorder has nothing to hear
 *   norest     a part that is slow on this PC does not rest
 *   storage    nothing more fits into the saved settings
 * `fake` (test aid, not in the UI): pretend a game / a download / a render is going, to see the run refuse to start.
 */
export const breaks = { ptone: false,
	pticon: false, twins: false, peek: false, twice: false, stall: false, norest: false, storage: false, dates: false, squash: false, infoorder: false, menuframe: false, barelinks: false, foldgap: false, hiddenscroll: false, stock: false, dialog: false, faint: false, pbmask: false, achbox: false, chosen: false, oddmatch: false, look: false, epicfind: false, artother: false, linkown: false, tri: false, replay: false, artsharp: false, overwin: false, pttell: false, artfoot: false, edge: false, watchers: false, datafile: false, signin: false, xbox: false, squares: false, rowleft: false, reflection: false, barfill: false, ground: false, floatroom: false, barhide: false, row: false, feed: false, burger: false, theme: false, answers: false, offers: false, history: false, places: false, slowbar: false, console: false, retro: false, overlays: false, homebrew: false, slowpage: false, scrollmem: false, selectors: false, folder: false, deaf: false, layers: false, wrongpage: false, pausebtn: false, stores: false, uninstwait: false, orphan: false, stray: false, uninstgone: false, halfstart: false, cloudwait: false, slow: false, fake: '' as '' | 'game' | 'download' | 'render' };
(globalThis as any).__gpeBreak = breaks;
