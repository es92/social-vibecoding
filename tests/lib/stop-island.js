'use strict';

/**
 * Makes one island of the shell really throw, in a page Playwright drives.
 *
 * The product has no way to do this and should have none, so this goes
 * through React's own tree: it finds the boundary by its name, has it draw a
 * component that throws where its part was, and renders it. What follows is
 * what any error does: React unmounts the part, logs the error and asks the
 * boundary what to show.
 *
 * `await page.evaluate(stopIsland, 'MessagesScreen')`, true once it is done.
 * Self-contained: page.evaluate sends its source to the page.
 */
function stopIsland(name) {
  const key = Object.keys(document.body).find((k) => k.startsWith('__reactContainer$'));
  const rest = [document.body[key].stateNode.current];
  while (rest.length) {
    const fiber = rest.pop();
    const boundary = fiber.stateNode;
    if (fiber.tag === 1 && boundary && boundary.props.name === name && boundary.state && boundary.state.failed === false) {
      const draw = boundary.render;
      const Stops = () => { throw new Error(`made to stop: ${name}`); };
      boundary.render = function render() {
        if (this.state.failed) return draw.call(this);
        const part = [].concat(this.props.children)[0];
        return { ...part, type: Stops, props: {}, key: 'stops', ref: null };
      };
      boundary.forceUpdate();
      return true;
    }
    if (fiber.sibling) rest.push(fiber.sibling);
    if (fiber.child) rest.push(fiber.child);
  }
  return false;
}

module.exports = { stopIsland };
