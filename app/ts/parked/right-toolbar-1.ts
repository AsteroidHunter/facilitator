
  // restore the toolbar's open panel before the first paint
  (function(){
    try {
      var tool = localStorage.getItem("railtool");
      if (tool) document.documentElement.dataset.rail = tool;
    } catch (e) {}
  })();
