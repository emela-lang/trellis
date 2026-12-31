# Trellis

Pages of [Calyx](https://github.com/emela-lang/calyx) in a terminal, for
[Emela](https://github.com/emela-lang/emela). Experimental: it needs emela 0.30.0, its experimental
features `markup` and `default-arguments`, and the JS target on Node.js, and any version may change
how it is used.

```emela
import Calyx.Html.{p}
import Calyx.{Node, ReactiveState, part, show, text}
import Trellis
import Trellis.{Cyan, Rounded, Terminal, help, key, keys, style}

fn counter[V: Immediate, H]() -> Node[V, { Terminal, H }] {
  part(|| {
    terminal <- Terminal
    scoped with count = ReactiveState(0)
    show(
      <keys
        class="counter"
        bind={[
          key("up k", "more", || count.update(|n| n + 1)),
          key("down j", "less", || count.update(|n| n - 1)),
          key("q", "quit", || terminal.exit()),
        ]}
      >
        <p>count: #{count.get()}</p>
        <help />
      </keys>,
    )
  })
}

fn main() {
  Trellis.mount(|| counter(), sheet: [("counter", style(border: Rounded, padding: 1, color: Cyan))])
}
```

- The components, the states and `Calyx.Html` are those of Calyx. A component that uses nothing of
  Trellis runs in a browser too: `examples/todo` has an entry for each.
- What only a terminal has uses the effect `Terminal`. To show it with `Calyx.mount` is a compile
  error.
- `sheet` has the look of each `class`, as CSS has it on a page. `pane:focus` is for a `pane` that
  the focus is on or in.

## Keys

A key goes to the element that has the focus, and then to each `keys` around it, from the inside,
until one has it in `bind`. So a `q` in a text field is typed, and does not quit.

| Key | When nothing has bound it |
|---|---|
| Tab, Shift-Tab | The next or the previous element |
| Up, Down, Left, Right | The nearest element in that direction |
| Enter, Space | Presses a button or a checkbox |
| Enter in a field | Submits its form |
| Ctrl-C | Leaves. It cannot be bound |

`<help />` shows the keys that work where the focus is. A key with an empty `help` is not shown.
The names of the keys are at `key` in `src/lib.emel`. A `keys` with nothing in it to use has the
focus itself, so a pane can be chosen.

## Not there yet

- What does not fit on the screen is cut off: no scrolling, no wrapping, no width and height.
- Lists, tables, text areas and selects, spinners and progress bars. The columns of a `<table>` are
  not aligned.

## Tests

Calyx is taken from `../calyx` until a version with `mount_on` is out.

```sh
emela check
node --test test/screen.test.mjs
(cd examples/todo && emela pome install && emela test && emela build)
(cd examples/keys && emela pome install && emela build)
python test/terminal.py # needs pyte
```
