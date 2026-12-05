
  // the Spotify sign in opens in its own small window and comes back here. when
  // that window lands, hand the code to the board that opened it and close, so
  // nothing of the board itself is drawn twice and the app window never moves
  (function(){
    var code = new URLSearchParams(location.search).get("code");
    if (code && window.opener){
      try { window.opener.postMessage({ spotifyCode: code }, location.origin); } catch (e) {}
      window.close();
    }
  })();
