/**
 * "Break it on purpose" (Developer tools): each switch brings a bug we already had back, so Run diagnostics can be shown to catch it.
 * Not saved anywhere: a UI reload clears both.
 *   pticon     our play time box carries another icon than Steam's
 *   leadoff    the artwork of the settings window ignores the Overview's box
 *   iconstill  the icons of the sidebar stand still
 *   sameart    one game for every preview and the library in Steam's order, so no picture of the settings window ever changes
 *   wideskip   a wide picture not seen yet is passed over for the page header that was
 *   barenone   a list with nothing in it has words only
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
 *   itchkeep   an itch.io game takes its saves along when it is uninstalled
 *   emumake    a game without config files, and the profile's extra settings, count as matching the profile
 *   launchgone a shortcut keeps pointing at a launcher that was deleted
 *   launchfix  the launch fix comes back although the user turned it off or the game ran fine without it
 *   kindmark   no store has a logo
 *   slow       the time for a run is up at once
 *   scrollmem  a page left without scrolling keeps the place of the page before it, and scrolling is not heard
 *   shopsecond a page asked for while the shop starts tears the first start down
 *   bridgeonce a Steam part is drawn at once, also while its place is not in Steam's page
 *   refreshclose the sign-in closes when the open page is only drawn again
 *   signin     a sign-in in a freshly started store browser stops listening for the answer
 *   reflection a theme that hides or resizes the reflection under Recent Games gets a store mark on the play button
 *   barfill    the button in the store view's address bar is written again on every look, and clicks on it get lost
 *   squares    the squares beside Developer do not say what they stand for
 *   overlays   a picture that arrives gets no mark of its store, the stores have no logo, a pick is not taken over
 *   lines      one control on a settings page ends 6 px off the edge of the others
 *   linkink    links that look like buttons keep the page's text colour (blank in Steam360)
 *   longtip    the settings pages explain everything again, at length
 *   wrapper    our boxes in the right column do not wear the wrapper Steam's boxes have
 *   ownswitch  our switch keeps its plain shape instead of the theme's
 *   ownbar     the list of links has a scroll bar of its own instead of the theme's
 *   topbar     a page without tabs has a lower bar at the top
 *   linkmark   pointing at a link frames nothing in the picture
 *   linkdrag   a link in the hand does not push the others aside
 *   ownmenu    the small menus in the settings have colours of our own, not the theme's
 *   segcolour  a choice with an Off is grey also when it is on
 *   logohop    the logo on an account card is no layer of its own: it hops as its hover ends
 *   homegrow   the banner of the Overview (and of Backups) leaves no room for an open line
 *   listhop    a list of Saved Games has columns of its own
 *   tabwide    a tab of the settings window is as wide as its name
 *   backuphome another main folder takes along what has its own folder
 *   pvstay     the picture beside the settings is drawn anew with every tab
 *   cardgrow   an account card grows when its boxes open
 *   flat       the groups of the settings have no panel and the close X does not spin
 *   twochoice  a line has two controls that say which games it is for
 *   kindflash  the small page: Cloud is built anew and NEW is gone when the other kind of game is shown (reload the page after it)
 *   pushup     opening a line of the settings moves the list though there is room
 *   pagefull   the small page has more on it than fits (reload the window after it)
 *   slowframe  the frame in the settings' picture is placed with inline styles: Steam restyles its whole window for each
 *   twoghosts  a settings page that is left can stay under the next one when pages change fast
 *   playblue   the small page in the settings writes Play on the blue Install button of the page that is open
 *   bigaddress the address Big Picture leaves behind is not put right, so the next reload opens Save As
 *   bigtime    Big Picture's play bar does not get the play time of a non-Steam game
 *   propsbefore a hooked component of Steam sees its former props unswapped (Community Content in Big Picture stays empty)
 *   bigpage    a game page opened in Big Picture is not noticed
 *   feedall    Activity shows every kind of event, whatever is ticked
 *   ownact     the owner's unlocks are left out of Activity
 *   featfold   Featured gets no arrow (reopen the page after it)
 *   logofit    a wide logo counts as the header's background
 *   pickhide   games picked in another filter are forgotten by Shift and Ctrl+A, and Remove is not there when it cannot be used
 *   aboutown   a game's own choice for About is not looked at
 *   epicmove   a game taken out of Epic's records stays in them
 *   barrows    stats a theme stacks run on behind the first box of the page
 *   nolimit    Steam's download limit is not read
 *   ownedname  a game on another store is taken for this one by its name alone
 *   iconstuck  the live icon never plays its intro
 *   noanswer   the Overview says nothing when the backend does not answer: the modules are only missing
 *   webold     web requests go through Millennium, which answers nothing of ours meanwhile
 *   storedot   nothing puts a dot on the store button
 *   tailhop    the parts of a settings page creep through their last pixel, each rounded by itself
 *   fadefull   a faint picture comes in at full strength and drops back at the end of the move
 *   hostbox    the settings window is a CSS container: Steam's browser engine crashes when the window changes size
 *   latelayer  the parts of a settings page become layers only when it rests: they jump by a pixel
 *   landhop    a settings page hops by a pixel when it comes to rest
 *   achsort    the library's sort by achievements knows Steam games only
 *   epiccards  an Epic game installed from here is told to uninstall itself
 *   ownedself  a Steam game says it is owned on Steam
 *   removeown  removing several games at once also takes shortcuts the user made
 *   storeedge  the shop's window covers the edges that resize Steam's
 *   aboutclick About on a Steam game's page is set right by pressing Steam's button afterwards
 *   connected  games of launchers connected to GOG Galaxy count as GOG games
 *   hostlost   a box that went away with the old page is not put on the new one
 *   friendsadd friends of other stores are left out of Steam's friends box
 *   friendtwice somebody who is a friend on two stores stands there twice
 *   badgeshape the store badge does not take the corners of the picture
 *   friendleft friends of other stores are read on after the page was left
 *   friendloose the rules for whose play time and profile counts are left out
 *   steamsec   Steam's own Activity and Friends who play are not found: our news list stands there (reload the page after it)
 *   standin    a game that is not in the library has no entry again (reload the page after it)
 *   postnav    a post in Activity leaves the page (reload the page after it)
 *   hdrcap     the header stops at Steam's 320px again (reload the page after it)
 *   foldink    the fold-all icon is white whatever the icons beside it are
 *   achfit     the row of achievement icons runs out of a narrow box (reload the page after it)
 *   rings      our thin outlines go with a theme that removes all shadows
 *   turnself   "Turn Off" is offered for this plugin itself
 *   pagelook   the small page in the settings does not wear the look of Steam's page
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
 *   deadroots  a folder that is gone is offered as a folder to look in
 *   placerows  no install location is the default
 *   suggest    folders already looked in are suggested again
 *   freepage   the free games of one store list those of every store
 *   panelhop   the panel of Your Games leaves out the lines it has nothing for
 *   gamesort   the list of Your Games ignores the column it is sorted by
 *   addempty   Add Games opens on the installed games: every other store says 0
 *   addnohide  a line of Add Games has no button to hide it
 *   tabjump    Games and Add Games slide in as pages of their own
 *   noconsole  a console game is a standalone one on Games
 *   emusame    a setting several emulators share is written to the first one only
 *   emudiffer  a game that needs a fix is not counted among those that differ from the profile
 *   emupane    the picture of an emulator topic moves with its list
 *   emuscroll  a topic of the emulator profile opens where the page was scrolled to
 *   scaninst   the install locations are not searched although that is on
 *   xboxloose  everything in the Store app's list counts as an owned game
 *   addhop     the panel of Add Games leaves out the lines it has nothing for
 *   addstore   a store on Add Games lists the games of all stores
 *   addicons   the drive chart's rules reach the symbols of Add Games
 *   freeshift  the filters of the free games are as wide as their counts
 *   suggesthide a hidden suggestion is shown
 *   emurows    emulators without a game folder are left out
 *   pickspin   a + keeps spinning after Steam's folder window was closed
 *   drivesum   the parts of the storage picture are more than the drive
 *   artalone   the other source is asked although the fallback is off
 *   ovlrows    the overlay settings do not write what they show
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
 *   statwide   the numbers of the Overview are as wide as their words
 *   foldgrow   folding the Overview's box moves what is beside it
 *   rowart     a line shows no artwork when it is pointed at
 *   topart     no artwork in the top bar of the settings
 *   whoami     nobody at the foot of the sidebar
 *   noexit     a page that is left is gone at once
 *   seethrough the page that goes is still half there when the next one comes
 *   fangap     a missing cover leaves a gap that closes: the others move
 *   pvtwice    a tab change draws the live preview twice while it fades: its buttons light up
 *   ownfont    our windows are written in Steam's font whatever the theme says
 *   roundwin   our window and the picked page have corners of our own instead of Steam's
 *   menuflat   our entries stand in a game's menu one by one again
 *   coverflat  a lifted cover has no room and is cut off
 *   paperrow   the papers of Run Diagnostics walk in a straight line, none is thrown
 *   drivebare  drives show none of their games
 *   slowhas    a style rule makes a change in the window restyle all of it
 *   picpop     pictures that arrive late do not fade in
 *   artgone    a picture that Steam does not take leaves the place empty
 *   postmenu   a post in Activity has no menu of its own
 *   gwnjump    the pages of a game's window change without a move
 *   avifcut    an animation loses a frame when it becomes AVIF
 *   hdrkept    the height kept for the header is wrong
 *   linkicon   links have no icons although they are on
 *   linkfile   a link to a program is taken for a web address
 *   storezoom  the shops forget how far they were zoomed
 *   storerest  a shop out of sight goes on working
 *   storewait  the plugin answers nothing while the store browser starts
 *   heropos    the saved place of a header picture is not put on the page
 *   fitoften   the header is measured with every picture and on the page that is left
 *   ghostraw   the page that goes is another picture than the page that stood there
 *   slidelong  a long page is not cut to its frame while it slides
 *   nameoffer  a game with another name than its Steam page is not offered the right one
 *   savespop   the page Saves of the game window moves in empty, its content pops up after
 *   stillhold  every animated SteamGridDB picture keeps its connection: the rest stays black
 *   steamtime  play time Steam counted for a shortcut is not shown
 *   noname     our boxes do not carry Steam's name for the section
 *   kindlit    widgets of non-Steam pages light up on a Steam game's page
 *   minestale  a game just installed from GOG counts as GOG Galaxy's
 *   foldshow   picking a fold animation shows nothing
 *   friendagain a friend's pop-up comes again at once
 *   friendforget a reload forgets which friends were announced
 *   toastbare a toast about a game has no picture
 *   addtop Add on a cover is small and in the corner, on top of Hide
 *   pickown    About ignores a pick that is no example game (a Steam game)
 *   launchask  the launch fix is put in without asking
 *   addname    the search of Add Games does not look on Steam
 *   linkcol    a shortcut linked to a store stays out of that store's collection
 *   burgernow  the page menu button is measured while Steam builds the page
 *   blackart   a game without artwork gets a black box
 *   ovlflag    the overlay default of a store never reaches Steam's own switch
 *   linkground the links are compared with the page, not with the button they stand on
 *   herocard   the header picture in a card of the theme's gets a mark too
 *   markover   a mark lies on the play bar's buttons
 *   rowpop     rows that fade in by themselves stay unseen while their page comes, and pop in at the end
 *   movebar    a box of a page that comes shows a scroll bar for a moment
 *   keep       the figure at the bottom of About does not notice the mouse
 * `fake` (test aid, not in the UI): pretend a game / a download / a render is going, to see the run refuse to start.
 */
export const breaks = { storezoom: false, storerest: false, storewait: false, heropos: false, linkicon: false, linkfile: false, avifcut: false, hdrkept: false, ovlflag: false, kindlit: false, foldshow: false, minestale: false, linkcol: false, addname: false, launchask: false, friendagain: false, friendforget: false, addtop: false, toastbare: false, pickown: false, noname: false, steamtime: false, savespop: false, stillhold: false, nameoffer: false, slidelong: false, ghostraw: false, fitoften: false, burgernow: false, artgone: false, postmenu: false, gwnjump: false, menuflat: false, ownfont: false, iconstill: false, seethrough: false, sameart: false, wideskip: false, coverflat: false, paperrow: false, drivebare: false, slowhas: false, fangap: false, pvtwice: false, roundwin: false, ptone: false, statwide: false, foldgrow: false, rowart: false, topart: false, whoami: false, noexit: false, leadoff: false, barenone: false, picpop: false, blackart: false,
	linkground: false, herocard: false, markover: false, rowpop: false, movebar: false, keep: false, noanswer: false, webold: false, logofit: false, removeown: false, pickhide: false, aboutown: false, epicmove: false, nolimit: false, barrows: false, ownedname: false, ownedself: false, epiccards: false, iconstuck: false, friendleft: false, refreshclose: false, bridgeonce: false, shopsecond: false, achsort: false, landhop: false, tailhop: false, latelayer: false, hostbox: false, fadefull: false, storedot: false, storeedge: false, aboutclick: false, connected: false, hostlost: false, friendsadd: false, friendtwice: false, badgeshape: false, friendloose: false, noconsole: false, emusame: false, emuscroll: false, emupane: false, emudiffer: false, scaninst: false, xboxloose: false, placerows: false, pickspin: false, suggest: false, suggesthide: false, freepage: false, freeshift: false, gamesort: false, addempty: false, addnohide: false, tabjump: false, addhop: false, addstore: false, addicons: false, panelhop: false, emurows: false, deadroots: false, drivesum: false, artalone: false, ovlrows: false, pticon: false, itchkeep: false, launchfix: false, emumake: false, launchgone: false, kindmark: false, pvstay: false, logohop: false, homegrow: false, listhop: false, tabwide: false, backuphome: false, cardgrow: false, masters: false, pagelook: false, lines: false, rings: false, longtip: false, ownswitch: false, ownbar: false, topbar: false, linkmark: false, linkdrag: false, twochoice: false, flat: false, segcolour: false, ownmenu: false, kindflash: false, pushup: false, pagefull: false, ownact: false, feedall: false, bigpage: false, propsbefore: false, bigtime: false, bigaddress: false, playblue: false, twoghosts: false, slowframe: false, featfold: false, steamsec: false, standin: false, postnav: false, hdrcap: false, foldink: false, achfit: false, wrapper: false, linkink: false, turnself: false, twins: false, peek: false, twice: false, stall: false, norest: false, storage: false, dates: false, squash: false, infoorder: false, menuframe: false, barelinks: false, foldgap: false, hiddenscroll: false, stock: false, dialog: false, faint: false, pbmask: false, achbox: false, chosen: false, oddmatch: false, look: false, epicfind: false, artother: false, linkown: false, tri: false, replay: false, artsharp: false, overwin: false, pttell: false, artfoot: false, edge: false, watchers: false, datafile: false, signin: false, xbox: false, squares: false, rowleft: false, reflection: false, barfill: false, ground: false, floatroom: false, barhide: false, row: false, feed: false, burger: false, theme: false, answers: false, history: false, places: false, slowbar: false, console: false, retro: false, overlays: false, homebrew: false, slowpage: false, scrollmem: false, selectors: false, folder: false, deaf: false, layers: false, wrongpage: false, pausebtn: false, stores: false, uninstwait: false, orphan: false, stray: false, uninstgone: false, halfstart: false, dlctick: false, dlcnav: false, cloudwait: false, slow: false, fake: '' as '' | 'game' | 'download' | 'render' };
(globalThis as any).__gpeBreak = breaks;
