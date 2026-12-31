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
| Up, Down, Left, Right | The nearest element in that direction. Up and Down scroll too |
| Enter, Space | Presses a button or a checkbox |
| Enter in a field | Submits its form |
| Ctrl-C | Leaves. It cannot be bound |

`<help />` shows the keys that work where the focus is. A key with an empty `help` is not shown.
The names of the keys are at `key` in `src/lib.emel`. A `keys` with nothing in it to use has the
focus itself, so a pane can be chosen.

## Sizes

- An element is as large as what is in it. With `width` or `height`, `style` gives it a number of
  `Cells`, or `Fill`: what the others leave of the element around.
- `align` and `align_vertical` place what is in it, and `direction: Horizontal` puts its children
  beside one another.
- A long text goes on in the next line, also between Japanese characters. With `truncate: True` it
  is cut off with `…`.

```emela
sheet: [
  ("page", style(direction: Horizontal, gap: 1)),
  ("side", style(width: Cells(20), height: Fill, border: Rounded)),
  ("body", style(width: Fill, height: Fill, border: Rounded)),
]
```

## Scrolling

`<viewport>` takes what the others leave, and scrolls what is longer. A page that is longer than the
screen scrolls without one.

| Key | |
|---|---|
| Up, Down | The nearest element if it is on the screen, and otherwise one line |
| PageUp, PageDown, Home, End | A page, or all the way |
| The wheel | Three lines of the viewport under it |

Tab scrolls to the element that it goes to. With `follow={True}`, a viewport stays at its end while
more comes. A `keys` in a viewport can bind these keys, and one around it does not get them.
`examples/pager` shows a file.

## Lists

```emela
<list filter="search">
  <each
    items={todos.get()}
    key={|t| t.id}
    render={|t| row(
      <item on_select={|| at.set(t.get().id)} on_choose={|| open(t.get().id)}>#{t.get().title}</item>,
    )}
  />
</list>
```

- One `item` of a `list` is chosen: Up, Down, `k`, `j`, PageUp, PageDown, Home, End or a click.
  `on_select` tells of each one that is, also of the first, and of the next one when it is gone.
- Enter, or a click on the chosen one, calls `on_choose`.
- With a `filter`, `/` begins to filter the items by the words in them, Enter ends the typing and Esc
  the filter. The program has nothing to do for it. `filter` is what `<help />` says of it.
- The list has the focus as one element, and nothing in an `item` can have it. Up at the first item
  and Down at the last one leave the list.
- In a sheet, `name:selected` is the look of the chosen item of the class `name`.

A menu needs no `each`: write each `<item>`. `examples/list` has a list beside a pane that shows the
chosen item.

## Not there yet

- Tables, pages of a list, text areas and selects, spinners and progress bars. The columns of a `<table>` are
  not aligned.
- Scrolling to the left and to the right.

## Tests

Calyx is taken from `../calyx` until a version with `mount_on` is out.

```sh
emela check
node --test test/screen.test.mjs
(cd examples/todo && emela pome install && emela test && emela build)
(cd examples/keys && emela pome install && emela build)
(cd examples/pager && emela pome install && emela build)
(cd examples/list && emela pome install && emela test && emela build)
python test/terminal.py # needs pyte
```
